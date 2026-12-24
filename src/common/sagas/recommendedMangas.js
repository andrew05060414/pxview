import { normalize } from 'normalizr';
import { takeLatest, apply, select } from 'redux-saga/effects';
import {
  fetchRecommendedMangasSuccess,
  fetchRecommendedMangasFailure,
} from '../actions/recommendedMangas';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { RECOMMENDED_MANGAS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';

export function* handleFetchRecommendedMangas(action) {
  const entityRequest = yield select(getEntityRequestContext);
  try {
    const { options, nextUrl } = action.payload;
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      response = yield apply(pixiv, pixiv.mangaRecommended, [options]);
    }
    const normalized = normalize(
      response.illusts.filter((illust) => illust.visible && illust.id),
      Schemas.ILLUST_ARRAY,
    );
    yield putEntityResponse(
      entityRequest,
      fetchRecommendedMangasSuccess(
        normalized.entities,
        normalized.result,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchRecommendedMangasFailure());
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchRecommendedMangas() {
  yield takeLatest(RECOMMENDED_MANGAS.REQUEST, handleFetchRecommendedMangas);
}
