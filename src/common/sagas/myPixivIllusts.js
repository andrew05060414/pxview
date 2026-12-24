import { normalize } from 'normalizr';
import { apply, select } from 'redux-saga/effects';
import {
  fetchMyPixivIllustsSuccess,
  fetchMyPixivIllustsFailure,
} from '../actions/myPixivIllusts';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { MY_PIXIV_ILLUSTS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';
import takeLatestPerList from './takeLatestPerList';

export function* handleFetchMyPixivIllusts(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { nextUrl } = action.payload;
  try {
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      response = yield apply(pixiv, pixiv.illustMyPixiv);
    }
    const normalized = normalize(
      response.illusts.filter((illust) => illust.visible && illust.id),
      Schemas.ILLUST_ARRAY,
    );
    yield putEntityResponse(
      entityRequest,
      fetchMyPixivIllustsSuccess(
        normalized.entities,
        normalized.result,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchMyPixivIllustsFailure());
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchMyPixivIllusts() {
  yield takeLatestPerList(MY_PIXIV_ILLUSTS.REQUEST, handleFetchMyPixivIllusts);
}
