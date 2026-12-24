import { normalize } from 'normalizr';
import { apply, select } from 'redux-saga/effects';
import {
  fetchFollowingUserNovelsSuccess,
  fetchFollowingUserNovelsFailure,
} from '../actions/followingUserNovels';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { FOLLOWING_USER_NOVELS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';
import takeLatestPerList from './takeLatestPerList';

export function* handleFetchFollowingUserNovels(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { nextUrl, options } = action.payload;
  try {
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      response = yield apply(pixiv, pixiv.novelFollow, [options]);
    }
    const normalized = normalize(
      response.novels.filter((illust) => illust.visible && illust.id),
      Schemas.NOVEL_ARRAY,
    );
    // eslint-disable-next-line max-len
    yield putEntityResponse(
      entityRequest,
      fetchFollowingUserNovelsSuccess(
        normalized.entities,
        normalized.result,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchFollowingUserNovelsFailure());
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchFollowingUserNovels() {
  yield takeLatestPerList(
    FOLLOWING_USER_NOVELS.REQUEST,
    handleFetchFollowingUserNovels,
  );
}
