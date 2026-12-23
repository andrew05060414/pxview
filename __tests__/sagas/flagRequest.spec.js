import { DeviceEventEmitter } from 'react-native';
import { applyMiddleware, combineReducers, createStore } from 'redux';
import createSagaMiddleware from 'redux-saga';
import { all } from 'redux-saga/effects';
import { REHYDRATE } from 'redux-persist';
import pixiv from '../../src/common/helpers/apiClient';
import i18n from '../../src/common/helpers/i18n';
import { eventMiddleware } from '../../src/common/helpers/pxviewEvents';
import bookmarkLibrary from '../../src/common/reducers/bookmarkLibrary';
import entities from '../../src/common/reducers/entities';
import {
  bookmarkIllust,
  unbookmarkIllust,
} from '../../src/common/actions/bookmarkIllust';
import {
  bookmarkNovel,
  unbookmarkNovel,
} from '../../src/common/actions/bookmarkNovel';
import { followUser, unfollowUser } from '../../src/common/actions/followUser';
import {
  watchBookmarkIllust,
  watchUnbookmarkIllust,
} from '../../src/common/sagas/bookmarkIllust';
import {
  watchBookmarkNovel,
  watchUnbookmarkNovel,
} from '../../src/common/sagas/bookmarkNovel';
import {
  watchFollowUser,
  watchUnfollowUser,
} from '../../src/common/sagas/followUser';
import { AUTH_LOGOUT } from '../../src/common/constants/actionTypes';

const OFFLINE = 'Network request failed';
const REFUSED = { error: { message: 'refused' } };

const kinds = [
  {
    name: 'illust',
    type: 'illusts',
    flag: 'is_bookmarked',
    add: bookmarkIllust,
    remove: unbookmarkIllust,
    methods: ['bookmarkIllust', 'unbookmarkIllust', 'illustBookmarkDetail'],
    detail: (value) => ({ bookmark_detail: { is_bookmarked: value } }),
    message: 'likeError',
  },
  {
    name: 'novel',
    type: 'novels',
    flag: 'is_bookmarked',
    add: bookmarkNovel,
    remove: unbookmarkNovel,
    methods: ['bookmarkNovel', 'unbookmarkNovel', 'novelBookmarkDetail'],
    detail: (value) => ({ bookmark_detail: { is_bookmarked: value } }),
    message: 'likeError',
  },
  {
    name: 'user',
    type: 'users',
    flag: 'is_followed',
    add: followUser,
    remove: unfollowUser,
    methods: ['followUser', 'unfollowUser', 'userFollowDetail'],
    detail: (value) => ({ follow_detail: { is_followed: value } }),
    message: 'followError',
  },
];

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe.each(kinds)('$name bookmark or follow requests', (kind) => {
  const { type, flag, add, remove, methods } = kind;
  let store;
  let task;
  let toast;
  let reporter;
  // The requests sent to Pixiv, in order, each with resolve and reject.
  let requests;

  const setup = (value) => {
    const item = { id: 1, user: 9, title: 'Work', [flag]: value };
    const sagaMiddleware = createSagaMiddleware();
    reporter = { enqueue: jest.fn() };
    store = createStore(
      combineReducers({ entities, bookmarkLibrary }),
      applyMiddleware(eventMiddleware(reporter), sagaMiddleware),
    );
    store.dispatch({
      type: 'LOADED',
      payload: {
        entities: {
          [type]: { 1: item },
          userProfiles: { 1: { id: 1, user: item } },
        },
      },
    });
    task = sagaMiddleware.run(function* root() {
      yield all([
        watchBookmarkIllust(),
        watchUnbookmarkIllust(),
        watchBookmarkNovel(),
        watchUnbookmarkNovel(),
        watchFollowUser(),
        watchUnfollowUser(),
      ]);
    });
  };
  const getFlag = () => store.getState().entities[type][1][flag];
  const answer = async (index, isAccepted) => {
    if (isAccepted) {
      requests[index].resolve({});
    } else {
      requests[index].reject(OFFLINE);
    }
    await settle();
  };

  beforeEach(() => {
    requests = [];
    methods.forEach((method) => {
      jest.spyOn(pixiv, method).mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            requests.push({ method, resolve, reject });
          }),
      );
    });
    toast = jest.spyOn(DeviceEventEmitter, 'emit');
  });

  afterEach(() => {
    task.cancel();
    jest.restoreAllMocks();
  });

  test.each([
    ['add', add, false],
    ['removal', remove, true],
    ['edit of an existing one', add, true],
  ])('a failed %s is taken back with a message', async (_name, send, value) => {
    setup(value);
    const library = store.getState().bookmarkLibrary;
    store.dispatch(send(1));
    expect(getFlag()).toBe(send === add);

    await answer(0, false);
    expect(getFlag()).toBe(value);
    expect(toast.mock.calls).toEqual([['showToast', i18n[kind.message]]]);
    expect(reporter.enqueue).not.toHaveBeenCalled();
    expect(store.getState().bookmarkLibrary).toBe(library);
    if (type === 'users') {
      const { userProfiles } = store.getState().entities;
      expect(userProfiles[1].user.is_followed).toBe(value);
    }
  });

  test('a retry after a failure is saved and reported once', async () => {
    setup(false);
    store.dispatch(add(1));
    await answer(0, false);
    store.dispatch(add(1));
    await answer(1, true);

    expect(getFlag()).toBe(true);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(reporter.enqueue).toHaveBeenCalledTimes(1);
  });

  // Taps alternate, starting with the opposite of the first value. Answers are
  // [index of the tap, accepted] in the order they arrive.
  test.each([
    [false, [[1, true], [0, false]], false],
    [true, [[1, true], [0, false]], true],
    [false, [[0, false], [1, true]], false],
    [false, [[0, true], [1, false]], true],
    [false, [[1, false], [0, true]], true],
    [false, [[1, false], [0, false]], false],
    [false, [[1, true], [0, true]], false],
    [false, [[2, true], [1, true], [0, false]], true],
    [false, [[2, false], [0, true], [1, true]], false],
  ])(
    'quick taps from %s with answers %j end on %s',
    async (value, answers, expected) => {
      setup(value);
      for (let i = 0; i < answers.length; i += 1) {
        store.dispatch((i % 2 === 0) === value ? remove(1) : add(1));
      }
      for (const [index, isAccepted] of answers) {
        await answer(index, isAccepted);
      }
      expect(getFlag()).toBe(expected);
      expect(store.getState().entities.pendingFlags).toEqual({});
    },
  );

  test.each([
    ['nothing was left to remove', false, 0],
    ['Pixiv still has it', true, 1],
  ])('after a refused removal when %s', async (_name, value, toasts) => {
    setup(true);
    store.dispatch(remove(1));
    requests[0].reject(REFUSED);
    await settle();
    expect(requests[1].method).toBe(methods[2]);
    requests[1].resolve(kind.detail(value));
    await settle();

    expect(getFlag()).toBe(value);
    expect(toast).toHaveBeenCalledTimes(toasts);
  });

  test('a refused removal is taken back when Pixiv cannot be asked', async () => {
    setup(true);
    store.dispatch(remove(1));
    requests[0].reject(REFUSED);
    await settle();
    await answer(1, false);

    expect(getFlag()).toBe(true);
    expect(toast).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['accepted request wins over an older list', false, true, true],
    ['failed request keeps the newer value of a list', true, false, true],
  ])('%s loaded meanwhile', async (_name, loaded, isAccepted, expected) => {
    setup(false);
    store.dispatch(add(1));
    store.dispatch({
      type: 'LOADED',
      payload: { entities: { [type]: { 1: { id: 1, [flag]: loaded } } } },
    });
    await answer(0, isAccepted);

    expect(getFlag()).toBe(expected);
  });

  test('an answer after logout does not change the item', async () => {
    setup(true);
    store.dispatch(remove(1));
    store.dispatch({ type: AUTH_LOGOUT.SUCCESS });
    const loggedOut = store.getState().entities;
    await answer(0, false);

    expect(store.getState().entities).toBe(loggedOut);
  });

  test('an open request is not restored after a restart', async () => {
    setup(false);
    store.dispatch(add(1));
    const persisted = JSON.parse(JSON.stringify(store.getState().entities));
    expect(persisted.pendingFlags).not.toEqual({});

    const restored = entities(undefined, {
      type: REHYDRATE,
      payload: { entities: persisted },
    });
    expect(restored.pendingFlags).toEqual({});
    expect(restored[type]).toEqual(persisted[type]);
  });
});
