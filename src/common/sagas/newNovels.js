import { normalize } from 'normalizr';
import { takeLatest, apply, select } from 'redux-saga/effects';
import {
  fetchNewNovelsSuccess,
  fetchNewNovelsFailure,
} from '../actions/newNovels';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { NEW_NOVELS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';

export function* handleFetchNewNovels(action) {
  const entityRequest = yield select(getEntityRequestContext);
  try {
    const { nextUrl } = action.payload;
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      response = yield apply(pixiv, pixiv.novelNew);
    }
    const normalized = normalize(
      response.novels.filter((novel) => novel.visible && novel.id),
      Schemas.NOVEL_ARRAY,
    );
    yield putEntityResponse(
      entityRequest,
      fetchNewNovelsSuccess(
        normalized.entities,
        normalized.result,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchNewNovelsFailure());
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchNewNovels() {
  yield takeLatest(NEW_NOVELS.REQUEST, handleFetchNewNovels);
}
