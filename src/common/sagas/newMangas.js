import { normalize } from 'normalizr';
import { apply, select } from 'redux-saga/effects';
import {
  fetchNewMangasSuccess,
  fetchNewMangasFailure,
} from '../actions/newMangas';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { NEW_MANGAS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';
import takeLatestPerList from './takeLatestPerList';

export function* handleFetchNewMangas(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { nextUrl, options } = action.payload;
  try {
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      response = yield apply(pixiv, pixiv.mangaNew, [options]);
    }
    const normalized = normalize(
      response.illusts.filter((illust) => illust.visible && illust.id),
      Schemas.ILLUST_ARRAY,
    );
    yield putEntityResponse(
      entityRequest,
      fetchNewMangasSuccess(
        normalized.entities,
        normalized.result,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchNewMangasFailure());
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchNewMangas() {
  yield takeLatestPerList(NEW_MANGAS.REQUEST, handleFetchNewMangas);
}
