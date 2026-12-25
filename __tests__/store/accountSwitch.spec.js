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
    refreshAccessToken: jest.fn(),
    logout: jest.fn(),
    illustFollow: jest.fn(),
    illustNew: jest.fn(),
    illustWalkthrough: jest.fn(),
    bookmarkIllust: jest.fn(),
  },
}));

import {
  loginSuccess,
  logout,
  refreshAccessToken,
  tokenRequest,
} from '../../src/common/actions/auth';
import {
  bookmarkIllust,
  unbookmarkIllust,
  unbookmarkIllustFailure,
} from '../../src/common/actions/bookmarkIllust';
import { unbookmarkNovel } from '../../src/common/actions/bookmarkNovel';
import { unfollowUser } from '../../src/common/actions/followUser';
import { openModal } from '../../src/common/actions/modal';
import { fetchNewIllusts, fetchNewIllustsSuccess } from '../../src/common/actions/newIllusts';
import { getEntityRequestContext, withEntityRequest } from '../../src/common/helpers/entityRequest';
import { MODAL_TYPES } from '../../src/common/constants';
import {
  fetchWalkthroughIllusts,
  fetchWalkthroughIllustsSuccess,
} from '../../src/common/actions/walkthroughIllusts';
import { FOLLOWING_USER_ILLUSTS, READING_PROGRESS } from '../../src/common/constants/actionTypes';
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
    'readingProgressInfo',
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

  it.each([
    ['logout', logout()],
    ['login as another user', login(2)],
  ])('keeps the same device-local novel anchor and scalar progress after %s', (_name, action) => {
    const bookInfo = { tenths: 423, completed: false, updatedAt: 100 };
    const before = rootReducer(rootReducer(initial, login(1)), {
      type: READING_PROGRESS.SET,
      payload: { novelId: 7, page: 2, block: 3, offset: 0.2 },
      meta: { generation: 0, bookInfo },
    });
    const after = rootReducer(before, action);
    expect(after.readingProgress).toBe(before.readingProgress);
    expect(after.readingProgress[7]).toEqual({ page: 2, block: 3, offset: 0.2 });
    expect(after.readingProgressInfo).toBe(before.readingProgressInfo);
    expect(after.readingProgressInfo.byId[7]).toEqual(bookInfo);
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

  describe('likes and follows of works and users that stay loaded', () => {
    const loaded = (flag) => ({
      illusts: { 1: { id: 1, is_bookmarked: flag } },
      novels: { 2: { id: 2, title: 'novel', is_bookmarked: flag } },
      users: { 3: { id: 3, is_followed: flag } },
      userProfiles: {
        3: { id: 3, profile: {}, user: { id: 3, is_followed: flag } },
      },
    });
    const load = (flag) => ({
      type: 'LOADED',
      payload: { entities: loaded(flag) },
    });
    const after = (...actions) => actions.reduce(rootReducer, initial);
    const expected = (flag, epoch) => ({
      ...initial.entities,
      ...loaded(flag),
      flagSync: { epoch, revision: 0, confirmed: {} },
    });
    // Before the last user was remembered.
    const loggedOutByOlderVersion = () => {
      const state = after(login(1), load(true), logout());
      const { lastUserId, ...auth } = state.auth;
      return { ...state, auth };
    };

    it.each([
      ['again after a logout', [logout(), login(1)], 3],
      ['again after a second logout', [logout(), logout(), login(1)], 4],
      ['after editing the account', [login(1)], 1],
    ])('are kept for the same user logging in %s', (_name, actions, epoch) => {
      const { entities } = after(login(1), load(true), ...actions);
      expect(entities).toEqual(expected(true, epoch));
    });

    it.each([
      ['after a logout', [logout(), login(2)], 3],
      ['without a logout', [login(2)], 2],
      ['and the first one after that', [logout(), login(2), logout(), login(1)], 5],
    ])('are dropped for another user logging in %s', (_name, actions, epoch) => {
      const { entities } = after(login(1), load(true), ...actions);
      expect(entities).toEqual(expected(false, epoch));
    });

    it('drops an actual old list action across a direct account switch', () => {
      const before = after(login(1), load(true));
      const request = getEntityRequestContext(before);
      const switched = rootReducer(before, login(2));
      const late = withEntityRequest(
        request,
        fetchNewIllustsSuccess(loaded(true), [1], null),
      );
      expect(rootReducer(switched, late)).toBe(switched);
      expect(switched.newIllusts).toEqual(initial.newIllusts);
      expect(switched.entities).toEqual(expected(false, 2));
    });

    it('are dropped when it is not known whose they are', () => {
      const { entities } = rootReducer(loggedOutByOlderVersion(), login(1));
      expect(entities).toEqual(expected(false, 3));
    });

    it('go back to what Pixiv is known to hold when a request is cut off', () => {
      const open = after(
        login(1),
        load(true),
        unbookmarkNovel(2),
        unfollowUser(3),
      );
      expect(open.entities.novels[2].is_bookmarked).toBe(false);
      expect(open.entities.userProfiles[3].user.is_followed).toBe(false);
      const { entities } = rootReducer(open, logout());
      expect(entities).toEqual(expected(true, 2));
    });

    it('come back after a refused unlike, also when the works of the login screen arrive late', () => {
      const request = unbookmarkIllust(1);
      const { entities } = after(
        login(1),
        load(true),
        request,
        fetchWalkthroughIllustsSuccess(loaded(false), [1]),
        { ...unbookmarkIllustFailure(1), meta: { request } },
      );
      expect(entities).toEqual(expected(true, 1));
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

  it('keeps the likes of a user who logs in again after the session expired', async () => {
    pixiv.illustFollow.mockResolvedValueOnce(feed([101, 102]));
    pixiv.bookmarkIllust.mockResolvedValueOnce({});
    await logIn(1);
    await act(async () => store.dispatch(bookmarkIllust(101)));
    pixiv.refreshAccessToken.mockRejectedValueOnce({ error: 'invalid_grant' });
    await act(async () => store.dispatch(refreshAccessToken('refresh-1')));
    expect(store.getState().auth.user).toBeNull();

    pixiv.illustFollow.mockResolvedValueOnce(feed([103]));
    await logIn(1);
    const { illusts } = store.getState().entities;
    expect(illusts[101].is_bookmarked).toBe(true);
    expect(illusts[102].is_bookmarked).toBe(false);
  });

  it('keeps the likes of works that the login screen shows too', async () => {
    pixiv.illustFollow.mockResolvedValueOnce(feed([101]));
    pixiv.bookmarkIllust.mockResolvedValueOnce({});
    await logIn(1);
    await act(async () => store.dispatch(bookmarkIllust(101)));
    await logOut();
    pixiv.illustWalkthrough.mockResolvedValueOnce(feed([101, 102]));
    await act(async () => store.dispatch(fetchWalkthroughIllusts()));
    expect(store.getState().walkthroughIllusts.items).toEqual([101, 102]);

    pixiv.illustFollow.mockResolvedValueOnce(feed([103]));
    await logIn(1);
    const { illusts } = store.getState().entities;
    expect(illusts[101].is_bookmarked).toBe(true);
    expect(illusts[102].is_bookmarked).toBe(false);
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
