import { normalize } from 'normalizr';
import { takeLatest, apply, select } from 'redux-saga/effects';
import {
  fetchRecommendedNovelsSuccess,
  fetchRecommendedNovelsFailure,
} from '../actions/recommendedNovels';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { RECOMMENDED_NOVELS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';

export function* handleFetchRecommendedNovels(action) {
  const entityRequest = yield select(getEntityRequestContext);
  try {
    const { options, nextUrl } = action.payload;
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      response = yield apply(pixiv, pixiv.novelRecommended, [options]);
    }
    const normalized = normalize(
      response.novels.filter((novel) => novel.visible && novel.id),
      Schemas.NOVEL_ARRAY,
    );
    yield putEntityResponse(
      entityRequest,
      fetchRecommendedNovelsSuccess(
        normalized.entities,
        normalized.result,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchRecommendedNovelsFailure());
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchRecommendedNovels() {
  yield takeLatest(RECOMMENDED_NOVELS.REQUEST, handleFetchRecommendedNovels);
}
