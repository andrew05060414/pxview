import { normalize } from 'normalizr';
import { apply, select } from 'redux-saga/effects';
import {
  fetchMyPrivateBookmarkIllustsSuccess,
  fetchMyPrivateBookmarkIllustsFailure,
} from '../actions/myPrivateBookmarkIllusts';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { MY_PRIVATE_BOOKMARK_ILLUSTS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';
import takeLatestPerList from './takeLatestPerList';

export function* handleFetchMyPrivateBookmarkIllusts(action) {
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
      response = yield apply(pixiv, pixiv.userBookmarksIllust, [
        userId,
        options,
      ]);
    }
    const normalized = normalize(
      response.illusts.filter((illust) => illust.visible && illust.id),
      Schemas.ILLUST_ARRAY,
    );
    yield putEntityResponse(
      entityRequest,
      fetchMyPrivateBookmarkIllustsSuccess(
        normalized.entities,
        normalized.result,
        userId,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchMyPrivateBookmarkIllustsFailure(userId));
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchMyPrivateBookmarkIllusts() {
  yield takeLatestPerList(
    MY_PRIVATE_BOOKMARK_ILLUSTS.REQUEST,
    handleFetchMyPrivateBookmarkIllusts,
  );
}
