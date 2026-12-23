import { takeEvery, apply, put } from 'redux-saga/effects';
import {
  followUserSuccess,
  followUserFailure,
  unfollowUserSuccess,
  unfollowUserFailure,
} from '../actions/followUser';
import pixiv from '../helpers/apiClient';
import i18n from '../helpers/i18n';
import { FOLLOW_USER, UNFOLLOW_USER } from '../constants/actionTypes';
import { FOLLOWING_TYPES } from '../constants';
import {
  answerTo,
  handleFlagFailure,
  handleRemovalFailure,
} from './flagRequest';

export function* handleFollowUser(action) {
  const { userId, followType } = action.payload;
  try {
    const followTypeString =
      followType === FOLLOWING_TYPES.PRIVATE ? 'private' : 'public';
    yield apply(pixiv, pixiv.followUser, [userId, followTypeString]);
    yield put(answerTo(action, followUserSuccess(userId)));
  } catch (err) {
    yield* handleFlagFailure(
      action,
      followUserFailure(userId),
      err,
      i18n.followError,
    );
  }
}

export function* handleUnfollowUser(action) {
  const { userId } = action.payload;
  try {
    yield apply(pixiv, pixiv.unfollowUser, [userId]);
    yield put(answerTo(action, unfollowUserSuccess(userId)));
  } catch (err) {
    yield* handleRemovalFailure(
      action,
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
