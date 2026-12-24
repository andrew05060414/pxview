import { normalize } from 'normalizr';
import { takeEvery, apply, select } from 'redux-saga/effects';
import {
  fetchTrendingNovelTagsSuccess,
  fetchTrendingNovelTagsFailure,
} from '../actions/trendingNovelTags';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { TRENDING_NOVEL_TAGS } from '../constants/actionTypes';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';

export function* handleFetchTrendingNovelTags(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { options } = action.payload;
  try {
    const response = yield apply(pixiv, pixiv.trendingTagsNovel, [options]);
    const normalized = normalize(response.trend_tags, Schemas.ILLUST_TAG_ARRAY);
    yield putEntityResponse(
      entityRequest,
      fetchTrendingNovelTagsSuccess(normalized.entities, normalized.result),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchTrendingNovelTagsFailure());
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchTrendingNovelTags() {
  yield takeEvery(TRENDING_NOVEL_TAGS.REQUEST, handleFetchTrendingNovelTags);
}
