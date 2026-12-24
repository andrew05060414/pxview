import { normalize } from 'normalizr';
import { apply, put } from 'redux-saga/effects';
import {
  fetchUserIllustsSuccess,
  fetchUserIllustsFailure,
} from '../actions/userIllusts';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { USER_ILLUSTS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import takeLatestPerList from './takeLatestPerList';

export function* handleFetchUserIllusts(action) {
  const { userId, nextUrl } = action.payload;
  try {
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      const options = { type: 'illust' };
      response = yield apply(pixiv, pixiv.userIllusts, [userId, options]);
    }
    const normalized = normalize(
      response.illusts.filter((illust) => illust.visible && illust.id),
      Schemas.ILLUST_ARRAY,
    );
    yield put(
      fetchUserIllustsSuccess(
        normalized.entities,
        normalized.result,
        userId,
        response.next_url,
      ),
    );
  } catch (err) {
    yield put(fetchUserIllustsFailure(userId));
    yield put(addError(err));
  }
}

export function* watchFetchUserIllusts() {
  yield takeLatestPerList(
    USER_ILLUSTS.REQUEST,
    handleFetchUserIllusts,
    ({ userId }) => userId,
  );
}
