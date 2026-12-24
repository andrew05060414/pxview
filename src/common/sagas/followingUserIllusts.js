import { normalize } from 'normalizr';
import { apply, select } from 'redux-saga/effects';
import {
  fetchFollowingUserIllustsSuccess,
  fetchFollowingUserIllustsFailure,
} from '../actions/followingUserIllusts';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { FOLLOWING_USER_ILLUSTS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';
import takeLatestPerList from './takeLatestPerList';

export function* handleFetchFollowingUserIllusts(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { nextUrl, options } = action.payload;
  try {
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      response = yield apply(pixiv, pixiv.illustFollow, [options]);
    }
    const normalized = normalize(
      response.illusts.filter((illust) => illust.visible && illust.id),
      Schemas.ILLUST_ARRAY,
    );
    // eslint-disable-next-line max-len
    yield putEntityResponse(
      entityRequest,
      fetchFollowingUserIllustsSuccess(
        normalized.entities,
        normalized.result,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchFollowingUserIllustsFailure());
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchFollowingUserIllusts() {
  yield takeLatestPerList(
    FOLLOWING_USER_ILLUSTS.REQUEST,
    handleFetchFollowingUserIllusts,
  );
}
