import { normalize } from 'normalizr';
import { takeEvery, apply, select } from 'redux-saga/effects';
import {
  fetchIllustDetailSuccess,
  fetchIllustDetailFailure,
} from '../actions/illustDetail';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { ILLUST_DETAIL } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';

export function* handleFetchIllustDetail(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { illustId } = action.payload;
  try {
    const response = yield apply(pixiv, pixiv.illustDetail, [illustId]);
    const normalized = normalize(response.illust, Schemas.ILLUST);
    yield putEntityResponse(
      entityRequest,
      fetchIllustDetailSuccess(
        normalized.entities,
        normalized.result,
        illustId,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchIllustDetailFailure(illustId));
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchIllustDetail() {
  yield takeEvery(ILLUST_DETAIL.REQUEST, handleFetchIllustDetail);
}
