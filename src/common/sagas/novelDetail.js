import { normalize } from 'normalizr';
import { takeEvery, apply, select } from 'redux-saga/effects';
import {
  fetchNovelDetailSuccess,
  fetchNovelDetailFailure,
} from '../actions/novelDetail';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { NOVEL_DETAIL } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';

export function* handleFetchNovelDetail(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { novelId } = action.payload;
  try {
    const response = yield apply(pixiv, pixiv.novelDetail, [novelId]);
    const normalized = normalize(response.novel, Schemas.NOVEL);
    yield putEntityResponse(
      entityRequest,
      fetchNovelDetailSuccess(normalized.entities, normalized.result, novelId),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchNovelDetailFailure(novelId));
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchNovelDetail() {
  yield takeEvery(NOVEL_DETAIL.REQUEST, handleFetchNovelDetail);
}
