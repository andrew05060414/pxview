import { normalize } from 'normalizr';
import { apply, select } from 'redux-saga/effects';
import {
  fetchIllustCommentsSuccess,
  fetchIllustCommentsFailure,
} from '../actions/illustComments';
import { addError } from '../actions/error';
import takeLatestPerList from './takeLatestPerList';
import pixiv from '../helpers/apiClient';
import { ILLUST_COMMENTS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';

export function* handleFetchIllustComments(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { illustId, options, nextUrl } = action.payload;
  try {
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      response = yield apply(pixiv, pixiv.illustCommentsV3, [
        illustId,
        options,
      ]);
    }
    //
    const normalized = normalize(
      response.comments,
      Schemas.ILLUST_COMMENT_ARRAY,
    );
    yield putEntityResponse(
      entityRequest,
      fetchIllustCommentsSuccess(
        normalized.entities,
        normalized.result,
        illustId,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchIllustCommentsFailure(illustId));
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchIllustComments() {
  yield takeLatestPerList(
    ILLUST_COMMENTS.REQUEST,
    handleFetchIllustComments,
    ({ illustId }) => illustId,
  );
}
