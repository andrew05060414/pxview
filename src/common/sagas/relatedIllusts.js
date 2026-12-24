import { normalize } from 'normalizr';
import { apply, select } from 'redux-saga/effects';
import {
  fetchRelatedIllustsSuccess,
  fetchRelatedIllustsFailure,
} from '../actions/relatedIllusts';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { RELATED_ILLUSTS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';
import takeLatestPerList from './takeLatestPerList';

export function* handleFetchRelatedIllusts(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { illustId, options, nextUrl } = action.payload;
  try {
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      response = yield apply(pixiv, pixiv.illustRelated, [illustId, options]);
    }
    const normalized = normalize(
      response.illusts.filter((illust) => illust.visible && illust.id),
      Schemas.ILLUST_ARRAY,
    );
    yield putEntityResponse(
      entityRequest,
      fetchRelatedIllustsSuccess(
        normalized.entities,
        normalized.result,
        illustId,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchRelatedIllustsFailure(illustId));
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchRelatedIllusts() {
  yield takeLatestPerList(
    RELATED_ILLUSTS.REQUEST,
    handleFetchRelatedIllusts,
    ({ illustId }) => illustId,
  );
}

// function shouldFetchRelatedIllust(state, illustId) {
//   if (!illustId) {
//     return false;
//   }
//   const results = state.relatedIllusts[illustId];
//   if (results && results.loading) {
//     return false;
//   } else {
//     return true;
//   }
// }
