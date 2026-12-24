import { takeEvery, apply, put, select } from 'redux-saga/effects';
import {
  bookmarkIllustSuccess,
  bookmarkIllustFailure,
  unbookmarkIllustSuccess,
  unbookmarkIllustFailure,
} from '../actions/bookmarkIllust';
import pixiv from '../helpers/apiClient';
import { getEntityRequestContext } from '../helpers/entityRequest';
import i18n from '../helpers/i18n';
import { BOOKMARK_ILLUST, UNBOOKMARK_ILLUST } from '../constants/actionTypes';
import { BOOKMARK_TYPES } from '../constants';
import {
  answerTo,
  handleFlagFailure,
  handleRemovalFailure,
} from './flagRequest';

export function* handleBookmarkIllust(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { illustId, bookmarkType, tags } = action.payload;
  try {
    const bookmarkTypeString =
      bookmarkType === BOOKMARK_TYPES.PRIVATE ? 'private' : 'public';
    yield apply(pixiv, pixiv.bookmarkIllust, [
      illustId,
      bookmarkTypeString,
      tags,
    ]);
    yield put(answerTo(action, bookmarkIllustSuccess(illustId), entityRequest));
  } catch (err) {
    yield* handleFlagFailure(
      action,
      entityRequest,
      bookmarkIllustFailure(illustId),
      err,
      i18n.likeError,
    );
  }
}

export function* handleUnbookmarkIllust(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { illustId } = action.payload;
  try {
    yield apply(pixiv, pixiv.unbookmarkIllust, [illustId]);
    yield put(answerTo(action, unbookmarkIllustSuccess(illustId), entityRequest));
  } catch (err) {
    yield* handleRemovalFailure(
      action,
      entityRequest,
      unbookmarkIllustFailure(illustId),
      err,
      i18n.likeError,
      pixiv.illustBookmarkDetail,
      illustId,
    );
  }
}

export function* watchBookmarkIllust() {
  yield takeEvery(BOOKMARK_ILLUST.REQUEST, handleBookmarkIllust);
}

export function* watchUnbookmarkIllust() {
  yield takeEvery(UNBOOKMARK_ILLUST.REQUEST, handleUnbookmarkIllust);
}
