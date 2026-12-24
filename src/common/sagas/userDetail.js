import { normalize } from 'normalizr';
import { takeEvery, apply, select } from 'redux-saga/effects';
import {
  fetchUserDetailSuccess,
  fetchUserDetailFailure,
} from '../actions/userDetail';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { USER_DETAIL } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';

export function* handleFetchUserDetail(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { userId } = action.payload;
  try {
    const response = yield apply(pixiv, pixiv.userDetail, [userId]);
    const transformedResult = {
      ...response,
      id: response.user.id,
    };
    const normalized = normalize(transformedResult, Schemas.USER_PROFILE);
    yield putEntityResponse(
      entityRequest,
      fetchUserDetailSuccess(normalized.entities, normalized.result, userId),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchUserDetailFailure(userId));
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchUserDetail() {
  yield takeEvery(USER_DETAIL.REQUEST, handleFetchUserDetail);
}
