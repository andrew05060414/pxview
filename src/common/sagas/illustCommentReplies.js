import { normalize } from 'normalizr';
import { apply, select } from 'redux-saga/effects';
import {
  fetchIllustCommentRepliesSuccess,
  fetchIllustCommentRepliesFailure,
} from '../actions/illustCommentReplies';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { ILLUST_COMMENT_REPLIES } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';
import takeLatestPerList from './takeLatestPerList';

export function* handleFetchIllustCommentReplies(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { commentId, options, nextUrl } = action.payload;
  try {
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      response = yield apply(pixiv, pixiv.illustCommentRepliesV2, [
        commentId,
        options,
      ]);
    }
    const normalized = normalize(
      response.comments,
      Schemas.ILLUST_COMMENT_ARRAY,
    );
    yield putEntityResponse(
      entityRequest,
      fetchIllustCommentRepliesSuccess(
        normalized.entities,
        normalized.result,
        commentId,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchIllustCommentRepliesFailure(commentId));
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchIllustCommentReplies() {
  yield takeLatestPerList(
    ILLUST_COMMENT_REPLIES.REQUEST,
    handleFetchIllustCommentReplies,
    ({ commentId }) => commentId,
  );
}
