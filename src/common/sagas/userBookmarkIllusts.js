import { normalize } from 'normalizr';
import { apply, put, select } from 'redux-saga/effects';
import {
  fetchUserBookmarkIllustsSuccess,
  fetchUserBookmarkIllustsFailure,
} from '../actions/userBookmarkIllusts';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { USER_BOOKMARK_ILLUSTS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getAuthUser } from '../selectors';
import takeLatestPerList from './takeLatestPerList';

export function* handleFetchUserBookmarkIllusts(action) {
  const { userId, tag, nextUrl } = action.payload;
  if (!(yield select(getAuthUser))) {
    // A filtered list asks for the whole one when it closes, also on a logout.
    return;
  }
  try {
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      const options = {};
      if (tag) {
        options.tag = tag;
      }
      response = yield apply(pixiv, pixiv.userBookmarksIllust, [
        userId,
        options,
      ]);
    }

    const normalized = normalize(
      response.illusts.filter((illust) => illust.visible && illust.id),
      Schemas.ILLUST_ARRAY,
    );
    // eslint-disable-next-line max-len
    yield put(
      fetchUserBookmarkIllustsSuccess(
        normalized.entities,
        normalized.result,
        userId,
        response.next_url,
      ),
    );
  } catch (err) {
    yield put(fetchUserBookmarkIllustsFailure(userId));
    yield put(addError(err));
  }
}

export function* watchFetchUserBookmarkIllusts() {
  yield takeLatestPerList(
    USER_BOOKMARK_ILLUSTS.REQUEST,
    handleFetchUserBookmarkIllusts,
    ({ userId }) => userId,
  );
}
