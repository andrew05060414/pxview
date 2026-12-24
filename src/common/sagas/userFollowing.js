import { normalize } from 'normalizr';
import { apply, select } from 'redux-saga/effects';
import {
  fetchUserFollowingSuccess,
  fetchUserFollowingFailure,
} from '../actions/userFollowing';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { USER_FOLLOWING } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';
import { FOLLOWING_TYPES } from '../constants';
import takeLatestPerList from './takeLatestPerList';

export function* handleFetchUserFollowing(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { userId, followingType, nextUrl } = action.payload;
  try {
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      const options = {
        restrict:
          followingType === FOLLOWING_TYPES.PRIVATE ? 'private' : 'public',
      };
      response = yield apply(pixiv, pixiv.userFollowing, [userId, options]);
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
      fetchUserFollowingSuccess(
        normalized.entities,
        normalized.result,
        userId,
        followingType,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchUserFollowingFailure(userId, followingType));
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchUserFollowing() {
  yield takeLatestPerList(
    USER_FOLLOWING.REQUEST,
    handleFetchUserFollowing,
    ({ followingType, userId }) => `${followingType}-${userId}`,
  );
}

// function shouldFetchUserFollowing(state, userId, followingType) {
//   //todo
//   const results = state.userFollowing[followingType][userId];
//   if (results && results.loading) {
//     return false;
//   }
//   else {
//     return true;
//   }
// }
