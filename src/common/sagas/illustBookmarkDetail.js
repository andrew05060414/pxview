import { takeLatest, apply, put } from 'redux-saga/effects';
import {
  fetchIllustBookmarkDetailSuccess,
  fetchIllustBookmarkDetailFailure,
} from '../actions/illustBookmarkDetail';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { ILLUST_BOOKMARK_DETAIL } from '../constants/actionTypes';

export function* handleFetchIllustBookmarkDetail(action) {
  const { illustId } = action.payload;
  try {
    const response = yield apply(pixiv, pixiv.illustBookmarkDetail, [illustId]);
    yield put(
      fetchIllustBookmarkDetailSuccess(response.bookmark_detail, illustId),
    );
  } catch (err) {
    yield put(fetchIllustBookmarkDetailFailure(illustId));
    yield put(addError(err));
  }
}

export function* watchFetchIllustBookmarkDetail() {
  // Only one dialog is open at a time: a late response for the previous work
  // must not fill in the dialog of the next one.
  yield takeLatest(
    ILLUST_BOOKMARK_DETAIL.REQUEST,
    handleFetchIllustBookmarkDetail,
  );
}
