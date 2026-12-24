import { takeEvery, apply, put, select } from 'redux-saga/effects';
import {
  bookmarkNovelSuccess,
  bookmarkNovelFailure,
  unbookmarkNovelSuccess,
  unbookmarkNovelFailure,
} from '../actions/bookmarkNovel';
import pixiv from '../helpers/apiClient';
import { getEntityRequestContext } from '../helpers/entityRequest';
import i18n from '../helpers/i18n';
import { BOOKMARK_NOVEL, UNBOOKMARK_NOVEL } from '../constants/actionTypes';
import { BOOKMARK_TYPES } from '../constants';
import {
  answerTo,
  handleFlagFailure,
  handleRemovalFailure,
} from './flagRequest';

export function* handleBookmarkNovel(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { novelId, bookmarkType, tags } = action.payload;
  try {
    const bookmarkTypeString =
      bookmarkType === BOOKMARK_TYPES.PRIVATE ? 'private' : 'public';
    yield apply(pixiv, pixiv.bookmarkNovel, [
      novelId,
      bookmarkTypeString,
      tags,
    ]);
    yield put(answerTo(action, bookmarkNovelSuccess(novelId), entityRequest));
  } catch (err) {
    yield* handleFlagFailure(
      action,
      entityRequest,
      bookmarkNovelFailure(novelId),
      err,
      i18n.likeError,
    );
  }
}

export function* handleUnbookmarkNovel(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { novelId } = action.payload;
  try {
    yield apply(pixiv, pixiv.unbookmarkNovel, [novelId]);
    yield put(answerTo(action, unbookmarkNovelSuccess(novelId), entityRequest));
  } catch (err) {
    yield* handleRemovalFailure(
      action,
      entityRequest,
      unbookmarkNovelFailure(novelId),
      err,
      i18n.likeError,
      pixiv.novelBookmarkDetail,
      novelId,
    );
  }
}

export function* watchBookmarkNovel() {
  yield takeEvery(BOOKMARK_NOVEL.REQUEST, handleBookmarkNovel);
}

export function* watchUnbookmarkNovel() {
  yield takeEvery(UNBOOKMARK_NOVEL.REQUEST, handleUnbookmarkNovel);
}
