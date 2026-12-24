import { normalize } from 'normalizr';
import { apply, select } from 'redux-saga/effects';
import {
  fetchSearchUsersSuccess,
  fetchSearchUsersFailure,
} from '../actions/searchUsers';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { SEARCH_USERS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';
import takeLatestPerList from './takeLatestPerList';

export function* handleFetchSearchUsers(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { navigationStateKey, word, nextUrl } = action.payload;
  try {
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      response = yield apply(pixiv, pixiv.searchUser, [word]);
    }
    const transformedResult = {
      ...response,
      user_previews: response.user_previews
        .filter((user) => user.illusts && user.illusts.length)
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
      fetchSearchUsersSuccess(
        normalized.entities,
        normalized.result,
        navigationStateKey,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchSearchUsersFailure(navigationStateKey));
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchSearchUsers() {
  yield takeLatestPerList(
    SEARCH_USERS.REQUEST,
    handleFetchSearchUsers,
    ({ navigationStateKey }) => navigationStateKey,
  );
}
