import { normalize } from 'normalizr';
import { takeLatest, apply, select } from 'redux-saga/effects';
import {
  fetchRecommendedIllustsSuccess,
  fetchRecommendedIllustsFailure,
} from '../actions/recommendedIllusts';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { RECOMMENDED_ILLUSTS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';

export function* handleFetchRecommendedIllusts(action) {
  const entityRequest = yield select(getEntityRequestContext);
  try {
    const { options, nextUrl } = action.payload;
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      response = yield apply(pixiv, pixiv.illustRecommended, [options]);
    }
    const normalized = normalize(
      response.illusts.filter((illust) => illust.visible && illust.id),
      Schemas.ILLUST_ARRAY,
    );
    yield putEntityResponse(
      entityRequest,
      fetchRecommendedIllustsSuccess(
        normalized.entities,
        normalized.result,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchRecommendedIllustsFailure());
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchRecommendedIllusts() {
  yield takeLatest(RECOMMENDED_ILLUSTS.REQUEST, handleFetchRecommendedIllusts);
}
