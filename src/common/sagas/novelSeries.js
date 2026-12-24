import { normalize } from 'normalizr';
import { apply, select } from 'redux-saga/effects';
import {
  fetchNovelSeriesSuccess,
  fetchNovelSeriesFailure,
} from '../actions/novelSeries';
import { addError } from '../actions/error';
import takeLatestPerList from './takeLatestPerList';
import pixiv from '../helpers/apiClient';
import { NOVEL_SERIES } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';

export function* handleFetchNovelSeries(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { seriesId, options, nextUrl } = action.payload;
  try {
    let response;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else {
      response = yield apply(pixiv, pixiv.novelSeries, [seriesId, options]);
    }
    //
    const normalized = normalize(
      response.novels.filter((novel) => novel.visible && novel.id),
      Schemas.NOVEL_ARRAY,
    );
    yield putEntityResponse(
      entityRequest,
      fetchNovelSeriesSuccess(
        normalized.entities,
        normalized.result,
        seriesId,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchNovelSeriesFailure(seriesId));
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchNovelSeries() {
  yield takeLatestPerList(
    NOVEL_SERIES.REQUEST,
    handleFetchNovelSeries,
    ({ seriesId }) => seriesId,
  );
}
