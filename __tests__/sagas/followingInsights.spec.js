import { applyMiddleware, combineReducers, createStore } from 'redux';
import createSagaMiddleware from 'redux-saga';
import { apply, put, select } from 'redux-saga/effects';
import pixiv from '../../src/common/helpers/apiClient';
import {
  handleSyncFollowingInsights,
  watchFollowingInsightsSync,
  getCancelRequested,
} from '../../src/common/sagas/followingInsights';
import {
  syncFollowingInsightsStart,
  syncFollowingInsightsProgress,
  syncFollowingInsightsBatch,
  syncFollowingInsightsSuccess,
  syncFollowingInsightsFailure,
  syncFollowingInsightsStop,
} from '../../src/common/actions/followingInsights';
import { loginSuccess } from '../../src/common/actions/auth';
import authReducer from '../../src/common/reducers/auth';
import followingInsights from '../../src/common/reducers/followingInsights';
import { getAuthUser } from '../../src/common/selectors';
import { AUTH_LOGOUT } from '../../src/common/constants/actionTypes';

const loginAs = (id) =>
  loginSuccess({ user: { id }, access_token: 'a', refresh_token: 'r' });

describe('followingInsights saga', () => {
  test('fails if user is not logged in', () => {
    const gen = handleSyncFollowingInsights();
    expect(gen.next().value).toEqual(select(getAuthUser));
    expect(gen.next(null).value).toEqual(
      put(syncFollowingInsightsFailure('user is not logged in')),
    );
    expect(gen.next().done).toBe(true);
  });

  test('syncs public and private following streams and finishes successfully', () => {
    const gen = handleSyncFollowingInsights();
    expect(gen.next().value).toEqual(select(getAuthUser));

    const user = { id: 100 };
    // Start stream 0 ('public')
    expect(gen.next(user).value).toEqual(select(getCancelRequested));

    // Page 1 (public)
    expect(gen.next(false).value).toEqual(
      apply(pixiv, pixiv.userFollowing, [100, { restrict: 'public' }]),
    );

    const publicResp = {
      user_previews: [
        {
          user: { id: 1, name: 'A' },
          profile: { total_illusts: 5 },
          illusts: [{ create_date: '2025-01-01' }],
        },
      ],
      next_url: null,
    };

    expect(gen.next(publicResp).value).toEqual(
      put(
        syncFollowingInsightsBatch([
          {
            id: '1',
            name: 'A',
            restrict: 'public',
            lastActiveAt: '2025-01-01',
            illustCount: 5,
            novelCount: 0,
          },
        ]),
      ),
    );
    expect(gen.next().value).toEqual(put(syncFollowingInsightsProgress(1, 1)));

    // Stream 1 ('private')
    expect(gen.next().value).toEqual(select(getCancelRequested));
    expect(gen.next(false).value).toEqual(
      apply(pixiv, pixiv.userFollowing, [100, { restrict: 'private' }]),
    );

    const privateResp = {
      user_previews: [],
      next_url: null,
    };
    expect(gen.next(privateResp).value).toEqual(
      put(syncFollowingInsightsProgress(1, 0)),
    );

    // End of all streams
    expect(gen.next().value).toEqual(
      put({
        type: 'PIXIV/FOLLOWING_INSIGHTS_SYNC_SUCCESS',
        payload: { timestamp: expect.any(Number) },
      }),
    );
    expect(gen.next().done).toBe(true);
  });

  test('stops gracefully when cancel is requested', () => {
    const gen = handleSyncFollowingInsights();
    expect(gen.next().value).toEqual(select(getAuthUser));
    expect(gen.next({ id: 100 }).value).toEqual(select(getCancelRequested));
    expect(gen.next(true).value).toEqual(put(syncFollowingInsightsStop()));
    expect(gen.next().done).toBe(true);
  });

  test.each([
    ['logout', () => ({ type: AUTH_LOGOUT.SUCCESS })],
    ['login as another user', () => loginAs(2)],
  ])('stops on %s and can be started again', async (_name, authChange) => {
    jest.useFakeTimers();
    const page = (id, nextUrl) => ({
      user_previews: [{ user: { id, name: `User ${id}` } }],
      next_url: nextUrl,
    });
    const userFollowing = jest
      .spyOn(pixiv, 'userFollowing')
      .mockResolvedValue(page(10, 'page-2'));
    const requestUrl = jest
      .spyOn(pixiv, 'requestUrl')
      .mockResolvedValue(page(11, null));
    const sagaMiddleware = createSagaMiddleware();
    const store = createStore(
      combineReducers({ auth: authReducer, followingInsights }),
      applyMiddleware(sagaMiddleware),
    );
    const task = sagaMiddleware.run(watchFollowingInsightsSync);
    try {
      store.dispatch(loginAs(1));
      store.dispatch(syncFollowingInsightsStart());
      await jest.advanceTimersByTimeAsync(0);
      expect(store.getState().followingInsights.authors).toHaveProperty('10');

      store.dispatch(authChange());
      store.dispatch(loginAs(2));
      await jest.advanceTimersByTimeAsync(60000);
      expect(requestUrl).not.toHaveBeenCalled();
      expect(store.getState().followingInsights).toMatchObject({
        syncing: false,
        authors: {},
      });

      store.dispatch(syncFollowingInsightsStart());
      await jest.advanceTimersByTimeAsync(60000);
      expect(userFollowing).toHaveBeenLastCalledWith(2, {
        restrict: 'private',
      });
      expect(store.getState().followingInsights.syncing).toBe(false);
      expect(store.getState().followingInsights.lastSyncedAt).not.toBeNull();
    } finally {
      task.cancel();
      jest.restoreAllMocks();
      jest.useRealTimers();
    }
  });
});
