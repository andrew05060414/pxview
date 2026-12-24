import { normalize } from 'normalizr';
import { apply, select } from 'redux-saga/effects';
import {
  fetchUserFollowersSuccess,
  fetchUserFollowersFailure,
} from '../actions/userFollowers';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { USER_FOLLOWERS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';
import takeLatestPerList from './takeLatestPerList';

export function* handleFetchUserFollowers(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { userId, nextUrl } = action.payload;
  try {
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      response = yield apply(pixiv, pixiv.userFollower, [userId]);
    }
    const transformedResult = {
      ...response,
      user_previews: response.user_previews.map((result) => ({
        ...result,
        id: result.user.id,
      })),
    };
    const normalized = normalize(
      transformedResult.user_previews,
      Schemas.USER_PREVIEW_ARRAY,
    );
    yield putEntityResponse(
      entityRequest,
      fetchUserFollowersSuccess(
        normalized.entities,
        normalized.result,
        userId,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchUserFollowersFailure(userId));
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchUserFollowers() {
  yield takeLatestPerList(
    USER_FOLLOWERS.REQUEST,
    handleFetchUserFollowers,
    ({ userId }) => userId,
  );
}
