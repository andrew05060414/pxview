import { normalize } from 'normalizr';
import { apply, select } from 'redux-saga/effects';
import {
  fetchUserBookmarkNovelsSuccess,
  fetchUserBookmarkNovelsFailure,
} from '../actions/userBookmarkNovels';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { USER_BOOKMARK_NOVELS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';
import { getAuthUser } from '../selectors';
import takeLatestPerList from './takeLatestPerList';

export function* handleFetchUserBookmarkNovels(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { userId, tag, nextUrl } = action.payload;
  if (!(yield select(getAuthUser))) {
    // A filtered list asks for the whole one when it closes, also on a logout.
    return;
  }
  try {
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      const options = {};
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
      fetchUserBookmarkNovelsSuccess(
        normalized.entities,
        normalized.result,
        userId,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchUserBookmarkNovelsFailure(userId));
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchUserBookmarkNovels() {
  yield takeLatestPerList(
    USER_BOOKMARK_NOVELS.REQUEST,
    handleFetchUserBookmarkNovels,
    ({ userId }) => userId,
  );
}
