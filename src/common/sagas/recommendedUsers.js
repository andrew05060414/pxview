import { normalize } from 'normalizr';
import { apply, select } from 'redux-saga/effects';
import {
  fetchRecommendedUsersSuccess,
  fetchRecommendedUsersFailure,
} from '../actions/recommendedUsers';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { RECOMMENDED_USERS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';
import takeLatestPerList from './takeLatestPerList';

export function* handleFetchRecommendedUsers(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { options, nextUrl } = action.payload;
  try {
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      response = yield apply(pixiv, pixiv.userRecommended, [options]);
    }
    const transformedResult = {
      ...response,
      user_previews: response.user_previews
        .filter((result) => result.illusts && result.illusts.length)
        .map((result) => ({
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
      fetchRecommendedUsersSuccess(
        normalized.entities,
        normalized.result,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchRecommendedUsersFailure());
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchRecommendedUsers() {
  yield takeLatestPerList(
    RECOMMENDED_USERS.REQUEST,
    handleFetchRecommendedUsers,
  );
}
