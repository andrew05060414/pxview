import { cancel, fork, put, select, take } from 'redux-saga/effects';
import { refreshAccessToken } from '../actions/auth';
import {
  AUTH_LOGOUT,
  AUTH_REFRESH_ACCESS_TOKEN,
} from '../constants/actionTypes';
import { fetchRecommendedIllusts } from '../actions/recommendedIllusts';
import { fetchRecommendedNovels } from '../actions/recommendedNovels';
import { fetchRecommendedMangas } from '../actions/recommendedMangas';
import { fetchRecommendedUsers } from '../actions/recommendedUsers';
import { fetchFollowingUserIllusts } from '../actions/followingUserIllusts';
import { fetchFollowingUserNovels } from '../actions/followingUserNovels';
import { fetchNewIllusts } from '../actions/newIllusts';
import { fetchNewMangas } from '../actions/newMangas';
import { fetchNewNovels } from '../actions/newNovels';
import { fetchTrendingIllustTags } from '../actions/trendingIllustTags';
import { fetchTrendingNovelTags } from '../actions/trendingNovelTags';
import { fetchRanking } from '../actions/ranking';

const CONNECTION_CHANGE = '@@network-connectivity/CONNECTION_CHANGE';

export const NETWORK_SAGA_OPTIONS = {
  pingInterval: 10000,
  pingOnlyIfOffline: false,
  pingServerUrl: 'https://app-api.pixiv.net',
  pingTimeout: 5000,
};

// The [nextUrl, refreshing] arguments that repeat the request that failed. A
// list that is still loaded failed on its next page and keeps its items.
const getRetryArgs = ({ loaded, nextUrl }) =>
  loaded ? [nextUrl, false] : [undefined, true];

/**
 * Repeats the failed request of each list that has error: true (failed to load
 * while offline) when connectivity restores. For a list that never loaded this
 * mirrors what pull-to-refresh does — dispatches the same REQUEST action with
 * refreshing: true.
 *
 * Lists whose last request succeeded are not re-fetched.
 */
export function* handleNetworkRestore() {
  let state = yield select();

  const refreshToken = state?.auth?.user?.refreshToken;
  if (refreshToken && state?.auth?.needsTokenRefresh) {
    yield put(refreshAccessToken(refreshToken));
    // A failed refresh is repeated by keepAccessTokenFresh.
    const authResult = yield take([
      AUTH_REFRESH_ACCESS_TOKEN.SUCCESS,
      AUTH_LOGOUT.SUCCESS,
    ]);
    if (authResult.type !== AUTH_REFRESH_ACCESS_TOKEN.SUCCESS) {
      return;
    }
    state = yield select();
  }

  if (state.recommendedIllusts && state.recommendedIllusts.error) {
    yield put(
      fetchRecommendedIllusts(
        undefined,
        ...getRetryArgs(state.recommendedIllusts),
      ),
    );
  }
  if (state.recommendedNovels && state.recommendedNovels.error) {
    yield put(
      fetchRecommendedNovels(
        undefined,
        ...getRetryArgs(state.recommendedNovels),
      ),
    );
  }
  if (state.recommendedMangas && state.recommendedMangas.error) {
    yield put(
      fetchRecommendedMangas(
        undefined,
        ...getRetryArgs(state.recommendedMangas),
      ),
    );
  }
  if (state.recommendedUsers && state.recommendedUsers.error) {
    yield put(
      fetchRecommendedUsers(undefined, ...getRetryArgs(state.recommendedUsers)),
    );
  }
  // The feeds of followed users keep their visibility filter (public, private).
  if (state.followingUserIllusts && state.followingUserIllusts.error) {
    yield put(
      fetchFollowingUserIllusts(
        state.followingUserIllusts.options,
        ...getRetryArgs(state.followingUserIllusts),
      ),
    );
  }
  if (state.followingUserNovels && state.followingUserNovels.error) {
    yield put(
      fetchFollowingUserNovels(
        state.followingUserNovels.options,
        ...getRetryArgs(state.followingUserNovels),
      ),
    );
  }
  if (state.newIllusts && state.newIllusts.error) {
    yield put(fetchNewIllusts(...getRetryArgs(state.newIllusts)));
  }
  if (state.newMangas && state.newMangas.error) {
    yield put(fetchNewMangas(...getRetryArgs(state.newMangas)));
  }
  if (state.newNovels && state.newNovels.error) {
    yield put(fetchNewNovels(...getRetryArgs(state.newNovels)));
  }
  if (state.trendingIllustTags && state.trendingIllustTags.error) {
    yield put(fetchTrendingIllustTags(undefined, true));
  }
  if (state.trendingNovelTags && state.trendingNovelTags.error) {
    yield put(fetchTrendingNovelTags(undefined, true));
  }

  // ranking is keyed by rankingMode — only refresh modes that have error: true
  if (state.ranking) {
    const modes = Object.keys(state.ranking);
    for (let i = 0; i < modes.length; i += 1) {
      const mode = modes[i];
      if (state.ranking[mode] && state.ranking[mode].error) {
        // Keep the options of the failed request (language filter, past
        // ranking date) so the retry loads the same list.
        yield put(
          fetchRanking(
            mode,
            state.ranking[mode].options,
            ...getRetryArgs(state.ranking[mode]),
          ),
        );
      }
    }
  }
}

export function* watchNetworkRestore() {
  let wasConnected = true; // assume connected on start
  let restoreTask = null;
  while (true) {
    const action = yield take(CONNECTION_CHANGE);
    const isConnected = action.payload;
    if (!isConnected && restoreTask) {
      yield cancel(restoreTask);
      restoreTask = null;
    }
    if (isConnected && !wasConnected) {
      // Transitioned from offline -> online
      restoreTask = yield fork(handleNetworkRestore);
    }
    wasConnected = isConnected;
  }
}
