import { normalize } from 'normalizr';
import { apply, select } from 'redux-saga/effects';
import {
  fetchMyPrivateBookmarkNovelsSuccess,
  fetchMyPrivateBookmarkNovelsFailure,
} from '../actions/myPrivateBookmarkNovels';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { MY_PRIVATE_BOOKMARK_NOVELS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';
import takeLatestPerList from './takeLatestPerList';

export function* handleFetchMyPrivateBookmarkNovels(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { userId, tag, nextUrl } = action.payload;
  try {
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      const options = { restrict: 'private' };
      if (tag) {
        options.tag = tag;
      }
      response = yield apply(pixiv, pixiv.userBookmarksNovel, [
        userId,
        options,
      ]);
    }
    const normalized = normalize(
      response.novels.filter((novel) => novel.visible && novel.id),
      Schemas.NOVEL_ARRAY,
    );
    yield putEntityResponse(
      entityRequest,
      fetchMyPrivateBookmarkNovelsSuccess(
        normalized.entities,
        normalized.result,
        userId,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchMyPrivateBookmarkNovelsFailure(userId));
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchMyPrivateBookmarkNovels() {
  yield takeLatestPerList(
    MY_PRIVATE_BOOKMARK_NOVELS.REQUEST,
    handleFetchMyPrivateBookmarkNovels,
  );
}
