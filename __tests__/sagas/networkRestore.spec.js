import { put, select, take } from 'redux-saga/effects';
import { runSaga, stdChannel } from 'redux-saga';
import { logout, refreshAccessToken } from '../../src/common/actions/auth';
import {
  AUTH_LOGOUT,
  AUTH_REFRESH_ACCESS_TOKEN,
} from '../../src/common/constants/actionTypes';
import { fetchRecommendedIllusts } from '../../src/common/actions/recommendedIllusts';
import { fetchRecommendedUsers } from '../../src/common/actions/recommendedUsers';
import { fetchFollowingUserIllusts } from '../../src/common/actions/followingUserIllusts';
import { fetchFollowingUserNovels } from '../../src/common/actions/followingUserNovels';
import { fetchNewNovels } from '../../src/common/actions/newNovels';
import { fetchTrendingIllustTags } from '../../src/common/actions/trendingIllustTags';
import { fetchTrendingNovelTags } from '../../src/common/actions/trendingNovelTags';
import { fetchRanking } from '../../src/common/actions/ranking';
import {
  NETWORK_SAGA_OPTIONS,
  handleNetworkRestore,
  watchNetworkRestore,
} from '../../src/common/sagas/networkRestore';

const CONNECTION_CHANGE = '@@network-connectivity/CONNECTION_CHANGE';

describe('watchNetworkRestore', () => {
  it('refreshes failed lists when connectivity changes from offline to online', () => {
    const generator = handleNetworkRestore();

    expect(generator.next().value).toEqual(select());

    const state = {
      recommendedIllusts: { error: true },
      recommendedUsers: { error: true },
      newNovels: { error: true },
      trendingIllustTags: { error: true },
      trendingNovelTags: { error: true },
      ranking: {
        day: { error: true },
        DAILY_MALE_NOVEL: { error: true, options: { language: 'zh-CN' } },
        week: { error: false },
      },
    };

    expect(generator.next(state).value).toEqual(
      put(fetchRecommendedIllusts(undefined, undefined, true)),
    );
    expect(generator.next().value).toEqual(
      put(fetchRecommendedUsers(undefined, undefined, true)),
    );
    expect(generator.next().value).toEqual(
      put(fetchNewNovels(undefined, true)),
    );
    expect(generator.next().value).toEqual(
      put(fetchTrendingIllustTags(undefined, true)),
    );
    expect(generator.next().value).toEqual(
      put(fetchTrendingNovelTags(undefined, true)),
    );
    expect(generator.next().value).toEqual(
      put(fetchRanking('day', undefined, undefined, true)),
    );
    expect(generator.next().value).toEqual(
      put(
        fetchRanking(
          'DAILY_MALE_NOVEL',
          { language: 'zh-CN' },
          undefined,
          true,
        ),
      ),
    );
    expect(generator.next().done).toBe(true);
  });

  it('continues with the page that failed in lists that are already loaded', () => {
    const generator = handleNetworkRestore();

    generator.next();

    const failedPage = { error: true, loaded: true, nextUrl: 'page-2' };
    const state = {
      recommendedIllusts: failedPage,
      newNovels: failedPage,
      ranking: { week: { ...failedPage, options: { date: '2026-01-01' } } },
    };

    expect(generator.next(state).value).toEqual(
      put(fetchRecommendedIllusts(undefined, 'page-2', false)),
    );
    expect(generator.next().value).toEqual(
      put(fetchNewNovels('page-2', false)),
    );
    expect(generator.next().value).toEqual(
      put(fetchRanking('week', { date: '2026-01-01' }, 'page-2', false)),
    );
    expect(generator.next().done).toBe(true);
  });

  it('keeps the visibility filter of the followed feeds', () => {
    const generator = handleNetworkRestore();

    generator.next();

    const state = {
      followingUserIllusts: { error: true, options: { restrict: 'private' } },
      followingUserNovels: { error: true, options: { restrict: 'public' } },
    };

    expect(generator.next(state).value).toEqual(
      put(fetchFollowingUserIllusts({ restrict: 'private' }, undefined, true)),
    );
    expect(generator.next().value).toEqual(
      put(fetchFollowingUserNovels({ restrict: 'public' }, undefined, true)),
    );
    expect(generator.next().done).toBe(true);
  });

  it('does not refresh when the connection remains online', () => {
    const generator = watchNetworkRestore();

    expect(generator.next().value).toEqual(take(CONNECTION_CHANGE));
    expect(generator.next({ payload: true }).value).toEqual(
      take(CONNECTION_CHANGE),
    );
  });

  it('periodically probes the Pixiv API even when Wi-Fi remains connected', () => {
    expect(NETWORK_SAGA_OPTIONS).toEqual({
      pingInterval: 10000,
      pingOnlyIfOffline: false,
      pingServerUrl: 'https://app-api.pixiv.net',
      pingTimeout: 5000,
    });
  });

  it('re-authenticates before refreshing errored lists when needsTokenRefresh is true', () => {
    const generator = handleNetworkRestore();

    expect(generator.next().value).toEqual(select());

    const preRefreshState = {
      auth: {
        user: { id: 123, refreshToken: 'rt-1' },
        needsTokenRefresh: true,
      },
      recommendedIllusts: { error: true },
    };

    expect(generator.next(preRefreshState).value).toEqual(
      put(refreshAccessToken('rt-1')),
    );
    expect(generator.next().value).toEqual(
      take([
        AUTH_REFRESH_ACCESS_TOKEN.SUCCESS,
        AUTH_LOGOUT.SUCCESS,
      ]),
    );
    expect(
      generator.next({ type: AUTH_REFRESH_ACCESS_TOKEN.SUCCESS }).value,
    ).toEqual(select());
    expect(
      generator.next({
        ...preRefreshState,
        auth: { user: { id: 123, refreshToken: 'rt-2' }, needsTokenRefresh: false },
      }).value,
    ).toEqual(put(fetchRecommendedIllusts(undefined, undefined, true)));
  });

  it('does not refresh lists if the user logged out before the token arrived', () => {
    const generator = handleNetworkRestore();

    expect(generator.next().value).toEqual(select());
    expect(
      generator.next({
        auth: { user: { id: 123, refreshToken: 'rt-1' }, needsTokenRefresh: true },
        recommendedIllusts: { error: true },
      }).value,
    ).toEqual(put(refreshAccessToken('rt-1')));
    expect(generator.next().value).toEqual(
      take([
        AUTH_REFRESH_ACCESS_TOKEN.SUCCESS,
        AUTH_LOGOUT.SUCCESS,
      ]),
    );
    expect(generator.next({ type: AUTH_LOGOUT.SUCCESS }).done).toBe(true);
  });

  describe('while the token is refreshed', () => {
    const failedToken = {
      type: AUTH_REFRESH_ACCESS_TOKEN.FAILURE,
    };
    const start = () => {
      const channel = stdChannel();
      const dispatched = [];
      const state = {
        auth: { user: { refreshToken: 'rt-1' }, needsTokenRefresh: true },
        recommendedIllusts: { error: true },
      };
      runSaga(
        {
          channel,
          dispatch: (action) => dispatched.push(action),
          getState: () => state,
        },
        watchNetworkRestore,
      );
      const connect = (payload) =>
        channel.put({ type: CONNECTION_CHANGE, payload });
      connect(false);
      connect(true);
      return { channel, connect, dispatched };
    };
    const lists = fetchRecommendedIllusts(undefined, undefined, true);
    const token = refreshAccessToken('rt-1');

    it('loads the lists after a later refresh succeeded', () => {
      const { channel, dispatched } = start();
      channel.put(failedToken);
      expect(dispatched).toEqual([token]);
      channel.put({ type: AUTH_REFRESH_ACCESS_TOKEN.SUCCESS });
      expect(dispatched).toEqual([token, lists]);
    });

    it('starts again when the connection was lost once more', () => {
      const { channel, connect, dispatched } = start();
      connect(false);
      channel.put(failedToken);
      connect(true);
      expect(dispatched).toEqual([token, token]);
      channel.put({ type: AUTH_REFRESH_ACCESS_TOKEN.SUCCESS });
      expect(dispatched).toEqual([token, token, lists]);
    });

    it('loads nothing after a logout', () => {
      const { channel, dispatched } = start();
      channel.put(logout());
      channel.put({ type: AUTH_REFRESH_ACCESS_TOKEN.SUCCESS });
      expect(dispatched).toEqual([token]);
    });
  });
});
