import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { FlatList } from 'react-native';
import { Provider, useSelector } from 'react-redux';
import { applyMiddleware, createStore } from 'redux';
import { persistReducer } from 'redux-persist';
import createSagaMiddleware from 'redux-saga';

jest.mock('react-native-paper', () => ({
  useTheme: () => ({ colors: { background: '#000000' } }),
  withTheme: (Component) => Component,
}));
jest.mock('@react-navigation/native', () => {
  const state = { key: 'tabs' };
  return {
    ...jest.requireActual('@react-navigation/native'),
    useNavigation: () => ({ push: jest.fn() }),
    useNavigationState: (selector) => selector(state),
    useScrollToTop: () => {},
  };
});
jest.mock('react-native-offline', () => ({
  reducer: (state = { isConnected: true }) => state,
  networkSaga: function* networkSaga() {},
}));
jest.mock('react-native-flash-message', () => ({ showMessage: jest.fn() }));
jest.mock('../../src/common/helpers/i18n', () => ({ getLanguage: () => 'en' }));
jest.mock('../../src/components/IllustItem', () => 'IllustItem');
jest.mock('../../src/common/helpers/apiClient', () => ({
  __esModule: true,
  default: {
    tokenRequest: jest.fn(),
    logout: jest.fn(),
    illustFollow: jest.fn(),
    illustNew: jest.fn(),
    bookmarkIllust: jest.fn(),
  },
}));

import {
  loginSuccess,
  logout,
  tokenRequest,
} from '../../src/common/actions/auth';
import { bookmarkIllust } from '../../src/common/actions/bookmarkIllust';
import { openModal } from '../../src/common/actions/modal';
import { fetchNewIllusts } from '../../src/common/actions/newIllusts';
import { MODAL_TYPES } from '../../src/common/constants';
import { FOLLOWING_USER_ILLUSTS } from '../../src/common/constants/actionTypes';
import pixiv from '../../src/common/helpers/apiClient';
import rootReducer from '../../src/common/reducers';
import rootSaga from '../../src/common/sagas';
import FollowingUserIllusts from '../../src/screens/NewWorks/FollowingUserIllusts';

const loginResponse = (id) => ({
  user: { id: `${id}` },
  access_token: `access-${id}`,
  refresh_token: `refresh-${id}`,
  expires_in: 3600,
});
const login = (id) => loginSuccess(loginResponse(id));

describe('account state in the root reducer', () => {
  // Every other slice has to belong to the account and start empty. A new
  // slice that is kept, e.g. a persisted setting, has to be added here.
  const deviceSlices = [
    'aiSettings',
    'bookmarkRules',
    'browsingHistoryIllusts',
    'browsingHistoryNovels',
    'error',
    'highlightTags',
    'i18n',
    'initialScreenSettings',
    'likeButtonSettings',
    'muteSettings',
    'muteTags',
    'muteUsers',
    'network',
    'novelRankingSettings',
    'novelSettings',
    'readingProgress',
    'readingSettings',
    'saveImageSettings',
    'searchHistory',
    'theme',
    'trendingSearchSettings',
    'walkthroughIllusts',
  ];
  // These reducers handle the account change themselves.
  const ownHandling = [
    'auth',
    'bookmarkLibrary',
    'classifications',
    'entities',
    'followingInsights',
  ];
  const initial = rootReducer(undefined, { type: '@@INIT' });
  const accountSlices = Object.keys(initial).filter(
    (slice) => !deviceSlices.includes(slice) && !ownHandling.includes(slice),
  );
  const usedBy = (userId) => {
    const state = rootReducer(initial, login(userId));
    [...accountSlices, ...deviceSlices].forEach((slice) => {
      state[slice] = { ...state[slice], usedBy: userId };
    });
    return state;
  };
  const pick = (state, slices) =>
    Object.fromEntries(slices.map((slice) => [slice, state[slice]]));

  it.each([
    ['logging out', logout()],
    ['logging in as another user', login(2)],
  ])('is dropped by %s, the rest is kept', (_name, action) => {
    const before = usedBy(1);
    const after = rootReducer(before, action);
    expect(pick(after, accountSlices)).toEqual(pick(initial, accountSlices));
    deviceSlices.forEach((slice) => expect(after[slice]).toBe(before[slice]));
    expect(Object.keys(after).sort()).toEqual(Object.keys(initial).sort());
  });

  it('includes the open dialog, which is shown on top of every screen', () => {
    const before = rootReducer(
      usedBy(1),
      openModal(MODAL_TYPES.FOLLOW, { userId: 5, isFollow: false }),
    );
    expect(before.modal.modalType).toBe('FOLLOW');
    expect(rootReducer(before, login(1)).modal).toBe(before.modal);
    expect(rootReducer(before, logout()).modal.modalType).toBeNull();
  });

  it('is kept when the same user logs in again after editing the account', () => {
    const before = usedBy(1);
    const after = rootReducer(before, login(1));
    accountSlices.forEach((slice) => expect(after[slice]).toBe(before[slice]));
  });

  it('is dropped behind redux-persist without losing its own key', () => {
    const storage = {
      getItem: () => Promise.resolve(null),
      setItem: () => Promise.resolve(),
      removeItem: () => Promise.resolve(),
    };
    const reducer = persistReducer(
      { key: 'root', storage, whitelist: ['theme'] },
      rootReducer,
    );
    const _persist = { version: 1, rehydrated: true };
    const after = reducer({ ...usedBy(1), _persist }, logout());
    expect(after._persist).toEqual(_persist);
    expect(after.theme.usedBy).toBe(1);
    expect(after.followingUserIllusts).toEqual(initial.followingUserIllusts);
  });

  it('includes the likes and follows of works and users that stay loaded', () => {
    const state = rootReducer(rootReducer(initial, login(1)), {
      type: 'LOADED',
      payload: {
        entities: {
          illusts: { 1: { id: 1, is_bookmarked: true } },
          novels: { 2: { id: 2, title: 'novel', is_bookmarked: true } },
          users: { 3: { id: 3, is_followed: true } },
          userProfiles: {
            3: { id: 3, profile: {}, user: { id: 3, is_followed: true } },
          },
        },
      },
    });
    const { entities } = rootReducer(state, logout());
    expect(entities).toEqual({
      ...initial.entities,
      illusts: { 1: { id: 1, is_bookmarked: false } },
      novels: { 2: { id: 2, title: 'novel', is_bookmarked: false } },
      users: { 3: { id: 3, is_followed: false } },
      userProfiles: {
        3: { id: 3, profile: {}, user: { id: 3, is_followed: false } },
      },
    });
  });
});

describe('switching accounts in the running app', () => {
  const feed = (ids) => ({
    illusts: ids.map((id) => ({
      id,
      visible: true,
      is_bookmarked: false,
      tags: [],
      user: { id: 9 },
    })),
    next_url: null,
  });
  // Shows the login screens without a user, like App.
  const TestApp = () => {
    const user = useSelector((state) => state.auth.user);
    return user ? <FollowingUserIllusts active /> : null;
  };

  let store;
  let actions;
  let task;
  let tree;

  const logIn = (id) =>
    act(async () => {
      pixiv.tokenRequest.mockResolvedValueOnce(loginResponse(id));
      store.dispatch(tokenRequest('code', 'verifier'));
    });
  const logOut = () => act(async () => store.dispatch(logout()));
  const shownIds = () =>
    tree.root.findByType(FlatList).props.data.map(({ id }) => id);

  beforeEach(async () => {
    pixiv.illustFollow.mockReset();
    pixiv.illustNew.mockReset();
    pixiv.bookmarkIllust.mockReset();
    jest.useFakeTimers();
    actions = [];
    const sagaMiddleware = createSagaMiddleware();
    store = createStore(
      rootReducer,
      applyMiddleware(sagaMiddleware, () => (next) => (action) => {
        actions.push(action.type);
        return next(action);
      }),
    );
    task = sagaMiddleware.run(rootSaga);
    await act(async () => {
      tree = renderer.create(
        <Provider store={store}>
          <TestApp />
        </Provider>,
      );
    });
  });

  afterEach(() => {
    act(() => tree.unmount());
    task.cancel();
    jest.useRealTimers();
  });

  it('loads the feed of the new account', async () => {
    pixiv.illustFollow.mockResolvedValueOnce(feed([101, 102]));
    await logIn(1);
    expect(shownIds()).toEqual([101, 102]);

    actions.length = 0;
    await logOut();
    expect(actions).not.toContain(FOLLOWING_USER_ILLUSTS.REQUEST);

    pixiv.illustFollow.mockResolvedValueOnce(feed([201]));
    await logIn(2);
    expect(pixiv.illustFollow).toHaveBeenCalledTimes(2);
    expect(shownIds()).toEqual([201]);
  });

  it('ignores a late answer for the previous account', async () => {
    pixiv.illustFollow.mockResolvedValue(feed([201]));
    let answer;
    pixiv.illustNew.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await logIn(1);
    await act(async () => store.dispatch(fetchNewIllusts()));
    await logOut();
    await logIn(2);
    await act(async () => answer(feed([101])));

    expect(store.getState().newIllusts).toMatchObject({
      loading: false,
      loaded: false,
      items: [],
    });
    expect(store.getState().entities.illusts).not.toHaveProperty('101');

    pixiv.illustNew.mockResolvedValueOnce(feed([202]));
    await act(async () => store.dispatch(fetchNewIllusts()));
    expect(store.getState().newIllusts.items).toEqual([202]);
  });

  it('can like a work whose like was still running at logout', async () => {
    pixiv.illustFollow.mockResolvedValue(feed([101]));
    pixiv.bookmarkIllust.mockReturnValueOnce(new Promise(() => {}));
    await logIn(1);
    await act(async () => store.dispatch(bookmarkIllust(101)));
    expect(store.getState().bookmarkIllust.pendingIds[101]).toBe(true);

    await logOut();
    await logIn(2);
    expect(store.getState().bookmarkIllust.pendingIds[101]).toBeFalsy();
    expect(store.getState().entities.illusts[101].is_bookmarked).toBe(false);

    pixiv.bookmarkIllust.mockResolvedValueOnce({});
    await act(async () => store.dispatch(bookmarkIllust(101)));
    expect(pixiv.bookmarkIllust).toHaveBeenCalledTimes(2);
    expect(store.getState().bookmarkIllust.pendingIds[101]).toBe(false);
    expect(store.getState().entities.illusts[101].is_bookmarked).toBe(true);
  });
});
