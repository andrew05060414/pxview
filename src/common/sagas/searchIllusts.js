import { normalize } from 'normalizr';
import { apply, select } from 'redux-saga/effects';
import {
  fetchSearchIllustsSuccess,
  fetchSearchIllustsFailure,
} from '../actions/searchIllusts';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { SEARCH_ILLUSTS } from '../constants/actionTypes';
import { SEARCH_PERIOD_TYPES } from '../constants';
import Schemas from '../constants/schemas';
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';
import { getAuthUser } from '../selectors';
import mapSearchPeriodToStartAndEndDates from '../helpers/searchPeriod';
import {
  buildSearchWord,
  stripLocalSearchOptions,
  mergeSearchResponses,
} from '../helpers/searchOptions';
import takeLatestPerList from './takeLatestPerList';

export function* handleFetchSearchIllusts(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { navigationStateKey, word, options, nextUrl } = action.payload;
  try {
    let response;
    let normalized;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
      normalized = normalize(
        response.illusts.filter((illust) => illust.visible && illust.id),
        Schemas.ILLUST_ARRAY,
      );
    } else {
      const searchWord = buildSearchWord(word, options);
      let finalOptions;
      if (options) {
        finalOptions = Object.keys(options)
          .filter((key) => options[key] && key !== 'period')
          .reduce((prev, key) => {
            prev[key] = options[key];
            return prev;
          }, {});
        finalOptions = stripLocalSearchOptions(finalOptions);
        if (
          !options.start_date &&
          !options.end_date &&
          options.period &&
          options.period !== SEARCH_PERIOD_TYPES.ALL
        ) {
          finalOptions = {
            ...finalOptions,
            ...mapSearchPeriodToStartAndEndDates(options.period),
          };
        }
      }
      const user = yield select(getAuthUser);
      if (options.sort && options.sort === 'popularity') {
        if (user.is_premium) {
          finalOptions.sort = 'popular_desc';
          response = yield apply(pixiv, pixiv.searchIllust, [
            searchWord,
            finalOptions,
          ]);
        } else {
          delete finalOptions.sort;
          const previewResponse = yield apply(
            pixiv,
            pixiv.searchIllustPopularPreview,
            [searchWord, finalOptions],
          );
          const regularResponse = yield apply(pixiv, pixiv.searchIllust, [
            searchWord,
            finalOptions,
          ]);
          response = mergeSearchResponses(
            previewResponse,
            regularResponse,
            'illusts',
          );
        }
      } else {
        response = yield apply(pixiv, pixiv.searchIllust, [
          searchWord,
          finalOptions,
        ]);
      }
      normalized = normalize(
        response.illusts.filter((illust) => illust.visible && illust.id),
        Schemas.ILLUST_ARRAY,
      );
      if (!response.illusts || !response.illusts.length) {
        // check if keyword is number, if is number, try to search illust by id
        const illustId = /^\s*\d+\s*$/.test(word) ? parseInt(word, 10) : 0;
        if (illustId) {
          try {
            response = yield apply(pixiv, pixiv.illustDetail, [illustId]);
            if (
              response.illust &&
              response.illust.visible &&
              response.illust.id
            ) {
              normalized = normalize([response.illust], Schemas.ILLUST_ARRAY);
            }
          } catch (err) {
            // An answer from the server means there is no such work. The API
            // client throws a string when the request itself failed.
            if (typeof err === 'string') {
              throw err;
            }
          }
        }
      }
    }

    yield putEntityResponse(
      entityRequest,
      fetchSearchIllustsSuccess(
        normalized.entities,
        normalized.result,
        navigationStateKey,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchSearchIllustsFailure(navigationStateKey));
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchSearchIllusts() {
  yield takeLatestPerList(
    SEARCH_ILLUSTS.REQUEST,
    handleFetchSearchIllusts,
    ({ navigationStateKey }) => navigationStateKey,
  );
}
