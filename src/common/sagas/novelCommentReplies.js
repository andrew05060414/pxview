import { normalize } from 'normalizr';
import { apply, select } from 'redux-saga/effects';
import {
  fetchNovelCommentRepliesSuccess,
  fetchNovelCommentRepliesFailure,
} from '../actions/novelCommentReplies';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { NOVEL_COMMENT_REPLIES } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';
import takeLatestPerList from './takeLatestPerList';

export function* handleFetchNovelCommentReplies(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { commentId, options, nextUrl } = action.payload;
  try {
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      response = yield apply(pixiv, pixiv.novelCommentRepliesV2, [
        commentId,
        options,
      ]);
    }
    const normalized = normalize(
      response.comments,
      Schemas.NOVEL_COMMENT_ARRAY,
    );
    yield putEntityResponse(
      entityRequest,
      fetchNovelCommentRepliesSuccess(
        normalized.entities,
        normalized.result,
        commentId,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchNovelCommentRepliesFailure(commentId));
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchNovelCommentReplies() {
  yield takeLatestPerList(
    NOVEL_COMMENT_REPLIES.REQUEST,
    handleFetchNovelCommentReplies,
    ({ commentId }) => commentId,
  );
}
