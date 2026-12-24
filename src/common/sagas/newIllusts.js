import { normalize } from 'normalizr';
import { apply, select } from 'redux-saga/effects';
import {
  fetchNewIllustsSuccess,
  fetchNewIllustsFailure,
} from '../actions/newIllusts';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { NEW_ILLUSTS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';
import takeLatestPerList from './takeLatestPerList';

export function* handleFetchNewIllusts(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { nextUrl, options } = action.payload;
  try {
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      response = yield apply(pixiv, pixiv.illustNew, [options]);
    }
    const normalized = normalize(
      response.illusts.filter((illust) => illust.visible && illust.id),
      Schemas.ILLUST_ARRAY,
    );
    yield putEntityResponse(
      entityRequest,
      fetchNewIllustsSuccess(
        normalized.entities,
        normalized.result,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchNewIllustsFailure());
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchNewIllusts() {
  yield takeLatestPerList(NEW_ILLUSTS.REQUEST, handleFetchNewIllusts);
}
