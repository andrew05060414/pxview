import { normalize } from 'normalizr';
import { apply, select } from 'redux-saga/effects';
import {
  fetchUserMangasSuccess,
  fetchUserMangasFailure,
} from '../actions/userMangas';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { USER_MANGAS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';
import takeLatestPerList from './takeLatestPerList';

export function* handleFetchUserMangas(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { userId, nextUrl } = action.payload;
  try {
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      const options = { type: 'manga' };
      response = yield apply(pixiv, pixiv.userIllusts, [userId, options]);
    }
    const normalized = normalize(
      response.illusts.filter((illust) => illust.visible && illust.id),
      Schemas.ILLUST_ARRAY,
    );
    yield putEntityResponse(
      entityRequest,
      fetchUserMangasSuccess(
        normalized.entities,
        normalized.result,
        userId,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchUserMangasFailure(userId));
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchUserMangas() {
  yield takeLatestPerList(
    USER_MANGAS.REQUEST,
    handleFetchUserMangas,
    ({ userId }) => userId,
  );
}
