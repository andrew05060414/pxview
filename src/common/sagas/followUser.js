import { takeEvery, apply, put, select } from 'redux-saga/effects';
import {
  followUserSuccess,
  followUserFailure,
  unfollowUserSuccess,
  unfollowUserFailure,
} from '../actions/followUser';
import pixiv from '../helpers/apiClient';
import { getEntityRequestContext } from '../helpers/entityRequest';
import i18n from '../helpers/i18n';
import { FOLLOW_USER, UNFOLLOW_USER } from '../constants/actionTypes';
import { FOLLOWING_TYPES } from '../constants';
import {
  answerTo,
  handleFlagFailure,
  handleRemovalFailure,
} from './flagRequest';

export function* handleFollowUser(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { userId, followType } = action.payload;
  try {
    const followTypeString =
      followType === FOLLOWING_TYPES.PRIVATE ? 'private' : 'public';
    yield apply(pixiv, pixiv.followUser, [userId, followTypeString]);
    yield put(answerTo(action, followUserSuccess(userId), entityRequest));
  } catch (err) {
    yield* handleFlagFailure(
      action,
      entityRequest,
      followUserFailure(userId),
      err,
      i18n.followError,
    );
  }
}

export function* handleUnfollowUser(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { userId } = action.payload;
  try {
    yield apply(pixiv, pixiv.unfollowUser, [userId]);
    yield put(answerTo(action, unfollowUserSuccess(userId), entityRequest));
  } catch (err) {
    yield* handleRemovalFailure(
      action,
      entityRequest,
      unfollowUserFailure(userId),
      err,
      i18n.followError,
      pixiv.userFollowDetail,
      userId,
    );
  }
}

export function* watchFollowUser() {
  yield takeEvery(FOLLOW_USER.REQUEST, handleFollowUser);
}

export function* watchUnfollowUser() {
  yield takeEvery(UNFOLLOW_USER.REQUEST, handleUnfollowUser);
}
