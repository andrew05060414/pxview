import { normalize } from 'normalizr';
import { takeLatest, apply, select } from 'redux-saga/effects';
import {
  fetchMyPixivNovelsSuccess,
  fetchMyPixivNovelsFailure,
} from '../actions/myPixivNovels';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { MY_PIXIV_NOVELS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';

export function* handleFetchMyPixivNovels(action) {
  const entityRequest = yield select(getEntityRequestContext);
  try {
    const { nextUrl } = action.payload;
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      response = yield apply(pixiv, pixiv.novelMyPixiv);
    }
    const normalized = normalize(
      response.novels.filter((novel) => novel.visible && novel.id),
      Schemas.NOVEL_ARRAY,
    );
    yield putEntityResponse(
      entityRequest,
      fetchMyPixivNovelsSuccess(
        normalized.entities,
        normalized.result,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchMyPixivNovelsFailure());
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchMyPixivNovels() {
  yield takeLatest(MY_PIXIV_NOVELS.REQUEST, handleFetchMyPixivNovels);
}
