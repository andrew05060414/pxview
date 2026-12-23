import { applyMiddleware, combineReducers, createStore } from 'redux';
import createSagaMiddleware from 'redux-saga';
import pixiv from '../../src/common/helpers/apiClient';
import { RANKING_FOR_UI } from '../../src/common/constants';
import ranking from '../../src/common/reducers/ranking';
import userBookmarkIllusts from '../../src/common/reducers/userBookmarkIllusts';
import userBookmarkNovels from '../../src/common/reducers/userBookmarkNovels';
import myPrivateBookmarkIllusts from '../../src/common/reducers/myPrivateBookmarkIllusts';
import myPrivateBookmarkNovels from '../../src/common/reducers/myPrivateBookmarkNovels';
import followingUserIllusts from '../../src/common/reducers/followingUserIllusts';
import followingUserNovels from '../../src/common/reducers/followingUserNovels';
import searchIllusts from '../../src/common/reducers/searchIllusts';
import searchNovels from '../../src/common/reducers/searchNovels';
import searchUsers from '../../src/common/reducers/searchUsers';
import * as rankingActions from '../../src/common/actions/ranking';
import * as userBookmarkIllustsActions from '../../src/common/actions/userBookmarkIllusts';
import * as userBookmarkNovelsActions from '../../src/common/actions/userBookmarkNovels';
import * as myPrivateBookmarkIllustsActions from '../../src/common/actions/myPrivateBookmarkIllusts';
import * as myPrivateBookmarkNovelsActions from '../../src/common/actions/myPrivateBookmarkNovels';
import * as followingUserIllustsActions from '../../src/common/actions/followingUserIllusts';
import * as followingUserNovelsActions from '../../src/common/actions/followingUserNovels';
import * as searchIllustsActions from '../../src/common/actions/searchIllusts';
import * as searchNovelsActions from '../../src/common/actions/searchNovels';
import * as searchUsersActions from '../../src/common/actions/searchUsers';
import { watchFetchRanking } from '../../src/common/sagas/ranking';
import { watchFetchUserBookmarkIllusts } from '../../src/common/sagas/userBookmarkIllusts';
import { watchFetchUserBookmarkNovels } from '../../src/common/sagas/userBookmarkNovels';
import { watchFetchMyPrivateBookmarkIllusts } from '../../src/common/sagas/myPrivateBookmarkIllusts';
import { watchFetchMyPrivateBookmarkNovels } from '../../src/common/sagas/myPrivateBookmarkNovels';
import { watchFetchFollowingUserIllusts } from '../../src/common/sagas/followingUserIllusts';
import { watchFetchFollowingUserNovels } from '../../src/common/sagas/followingUserNovels';
import { watchFetchSearchIllusts } from '../../src/common/sagas/searchIllusts';
import { watchFetchSearchNovels } from '../../src/common/sagas/searchNovels';
import { watchFetchSearchUsers } from '../../src/common/sagas/searchUsers';

const illustPage = (id, nextUrl = null) => ({
  illusts: [{ id, visible: true, user: { id: 1 } }],
  next_url: nextUrl,
});

const novelPage = (id, nextUrl = null) => ({
  novels: [{ id, visible: true, user: { id: 1 } }],
  next_url: nextUrl,
});

const userPage = (id, nextUrl = null) => ({
  user_previews: [{ user: { id }, illusts: [{ id: 1, user: { id } }] }],
  next_url: nextUrl,
});

// `keys` are two lists the reducer stores side by side.
const KEYED_LISTS = [
  {
    name: 'illust ranking',
    reducer: ranking,
    watcher: watchFetchRanking,
    method: 'illustRanking',
    page: illustPage,
    keys: [RANKING_FOR_UI.PAST_ILLUST, RANKING_FOR_UI.PAST_MANGA],
    clear: rankingActions.clearRanking,
    fetch: (key, mode, nextUrl) =>
      rankingActions.fetchRanking(key, { mode, date: '2020-01-01' }, nextUrl),
  },
  {
    name: 'novel ranking',
    reducer: ranking,
    watcher: watchFetchRanking,
    method: 'novelRanking',
    page: novelPage,
    keys: [RANKING_FOR_UI.PAST_NOVEL, RANKING_FOR_UI.DAILY_MALE_NOVEL],
    clear: rankingActions.clearRanking,
    fetch: (key, mode, nextUrl) =>
      rankingActions.fetchRanking(key, { mode, date: '2020-01-01' }, nextUrl),
  },
  {
    name: 'user bookmark illusts',
    reducer: userBookmarkIllusts,
    watcher: watchFetchUserBookmarkIllusts,
    method: 'userBookmarksIllust',
    page: illustPage,
    keys: [1, 2],
    clear: userBookmarkIllustsActions.clearUserBookmarkIllusts,
    fetch: userBookmarkIllustsActions.fetchUserBookmarkIllusts,
  },
  {
    name: 'user bookmark novels',
    reducer: userBookmarkNovels,
    watcher: watchFetchUserBookmarkNovels,
    method: 'userBookmarksNovel',
    page: novelPage,
    keys: [1, 2],
    clear: userBookmarkNovelsActions.clearUserBookmarkNovels,
    fetch: userBookmarkNovelsActions.fetchUserBookmarkNovels,
  },
  {
    name: 'illust search',
    reducer: searchIllusts,
    watcher: watchFetchSearchIllusts,
    method: 'searchIllust',
    page: illustPage,
    keys: ['search-1', 'search-2'],
    clear: searchIllustsActions.clearSearchIllusts,
    fetch: (key, period, nextUrl) =>
      searchIllustsActions.fetchSearchIllusts(key, 'cat', { period }, nextUrl),
  },
  {
    name: 'novel search',
    reducer: searchNovels,
    watcher: watchFetchSearchNovels,
    method: 'searchNovel',
    page: novelPage,
    keys: ['search-1', 'search-2'],
    clear: searchNovelsActions.clearSearchNovels,
    fetch: (key, period, nextUrl) =>
      searchNovelsActions.fetchSearchNovels(key, 'cat', { period }, nextUrl),
  },
  {
    name: 'user search',
    reducer: searchUsers,
    watcher: watchFetchSearchUsers,
    method: 'searchUser',
    page: userPage,
    keys: ['search-1', 'search-2'],
    clear: searchUsersActions.clearSearchUsers,
    fetch: searchUsersActions.fetchSearchUsers,
  },
];

const SINGLE_LISTS = [
  {
    name: 'private bookmark illusts',
    reducer: myPrivateBookmarkIllusts,
    watcher: watchFetchMyPrivateBookmarkIllusts,
    method: 'userBookmarksIllust',
    page: illustPage,
    clear: myPrivateBookmarkIllustsActions.clearMyPrivateBookmarkIllusts,
    fetch: (key, tag, nextUrl) =>
      myPrivateBookmarkIllustsActions.fetchMyPrivateBookmarkIllusts(
        1,
        tag,
        nextUrl,
      ),
  },
  {
    name: 'private bookmark novels',
    reducer: myPrivateBookmarkNovels,
    watcher: watchFetchMyPrivateBookmarkNovels,
    method: 'userBookmarksNovel',
    page: novelPage,
    clear: myPrivateBookmarkNovelsActions.clearMyPrivateBookmarkNovels,
    fetch: (key, tag, nextUrl) =>
      myPrivateBookmarkNovelsActions.fetchMyPrivateBookmarkNovels(
        1,
        tag,
        nextUrl,
      ),
  },
  {
    name: 'followed illusts',
    reducer: followingUserIllusts,
    watcher: watchFetchFollowingUserIllusts,
    method: 'illustFollow',
    page: illustPage,
    clear: followingUserIllustsActions.clearFollowingUserIllusts,
    fetch: (key, restrict, nextUrl) =>
      followingUserIllustsActions.fetchFollowingUserIllusts(
        { restrict },
        nextUrl,
      ),
  },
  {
    name: 'followed novels',
    reducer: followingUserNovels,
    watcher: watchFetchFollowingUserNovels,
    method: 'novelFollow',
    page: novelPage,
    clear: followingUserNovelsActions.clearFollowingUserNovels,
    fetch: (key, restrict, nextUrl) =>
      followingUserNovelsActions.fetchFollowingUserNovels(
        { restrict },
        nextUrl,
      ),
  },
];

const flush = () => new Promise((resolve) => setImmediate(resolve));

// Runs the real watcher and reducer; responses are answered by hand.
const setup = ({ reducer, watcher, method, page, keys }) => {
  const sagaMiddleware = createSagaMiddleware();
  const store = createStore(
    combineReducers({ list: reducer, auth: () => ({ user: { id: 1 } }) }),
    applyMiddleware(sagaMiddleware),
  );
  const task = sagaMiddleware.run(watcher);
  const pending = [];
  const request = () =>
    new Promise((resolve, reject) => {
      pending.push({ resolve, reject });
    });
  jest.spyOn(pixiv, method).mockImplementation(request);
  jest.spyOn(pixiv, 'requestUrl').mockImplementation(request);
  return {
    dispatch: store.dispatch,
    stop: () => task.cancel(),
    requestCount: () => pending.length,
    respond: async (index, id, nextUrl) => {
      pending[index].resolve(page(id, nextUrl));
      await flush();
    },
    fail: async (index) => {
      pending[index].reject('offline');
      await flush();
    },
    getList: (key) => {
      const { list } = store.getState();
      return keys ? list[key] : list;
    },
  };
};

describe('list requests after a filter change', () => {
  let app;

  afterEach(() => {
    app.stop();
    jest.restoreAllMocks();
  });

  describe.each([...KEYED_LISTS, ...SINGLE_LISTS])('$name', (list) => {
    const [key] = list.keys || [];
    const { clear, fetch } = list;

    beforeEach(() => {
      app = setup(list);
    });

    test('ignores a late response for the previous filter', async () => {
      app.dispatch(clear(key));
      app.dispatch(fetch(key, 'old'));
      app.dispatch(clear(key));
      app.dispatch(fetch(key, 'new'));

      await app.respond(0, 11, 'old-page-2');
      expect(app.getList(key).loading).toBe(true);
      expect(app.getList(key).items || []).toEqual([]);

      await app.respond(1, 21, 'new-page-2');
      expect(app.getList(key)).toMatchObject({
        loading: false,
        loaded: true,
        items: [21],
        nextUrl: 'new-page-2',
      });
    });

    test('ignores a late failure for the previous filter', async () => {
      app.dispatch(clear(key));
      app.dispatch(fetch(key, 'old'));
      app.dispatch(clear(key));
      app.dispatch(fetch(key, 'new'));

      await app.respond(1, 21, 'new-page-2');
      await app.fail(0);
      expect(app.getList(key)).toMatchObject({
        loading: false,
        loaded: true,
        items: [21],
      });
    });

    test('ignores a late next page of the previous filter', async () => {
      app.dispatch(clear(key));
      app.dispatch(fetch(key, 'old'));
      await app.respond(0, 11, 'old-page-2');
      app.dispatch(fetch(key, 'old', 'old-page-2'));
      app.dispatch(clear(key));
      app.dispatch(fetch(key, 'new'));

      await app.respond(1, 12, 'old-page-3');
      await app.respond(2, 21, 'new-page-2');
      expect(app.getList(key)).toMatchObject({
        loading: false,
        items: [21],
        nextUrl: 'new-page-2',
      });
    });

    test('a load-more does not cancel or join a running first page', async () => {
      app.dispatch(clear(key));
      app.dispatch(fetch(key, 'new'));
      app.dispatch(fetch(key, 'new', 'old-page-2'));
      expect(app.requestCount()).toBe(1);

      await app.respond(0, 21, 'new-page-2');
      expect(app.getList(key)).toMatchObject({
        loading: false,
        loaded: true,
        items: [21],
        nextUrl: 'new-page-2',
      });
    });

    test('loads the next pages once the first page has ended', async () => {
      app.dispatch(clear(key));
      app.dispatch(fetch(key, 'new'));
      await app.respond(0, 21, 'new-page-2');
      app.dispatch(fetch(key, 'new', 'new-page-2'));
      await app.respond(1, 22, 'new-page-3');
      app.dispatch(fetch(key, 'new', 'new-page-3'));
      await app.respond(2, 23);
      expect(app.getList(key)).toMatchObject({
        loading: false,
        items: [21, 22, 23],
      });
    });
  });

  test.each(KEYED_LISTS)(
    '$name: lists on different screens do not cancel each other',
    async (list) => {
      const { clear, fetch, keys } = list;
      app = setup(list);
      keys.forEach((key) => {
        app.dispatch(clear(key));
        app.dispatch(fetch(key, 'any'));
      });

      await app.respond(0, 11);
      await app.respond(1, 21);
      expect(app.getList(keys[0])).toMatchObject({
        loading: false,
        items: [11],
      });
      expect(app.getList(keys[1])).toMatchObject({
        loading: false,
        items: [21],
      });
    },
  );
});
