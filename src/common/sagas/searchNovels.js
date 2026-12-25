import { normalize } from 'normalizr';
import { apply, select } from 'redux-saga/effects';
import {
  fetchSearchNovelsSuccess,
  fetchSearchNovelsFailure,
} from '../actions/searchNovels';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { SEARCH_NOVELS } from '../constants/actionTypes';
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

// An explicit false must reach the API to turn these default-on options off.
const EXPLICIT_FALSE_KEYS = [
  'merge_plain_keyword_results',
  'include_translated_tag_results',
];

export function* handleFetchSearchNovels(action) {
  const entityRequest = yield select(getEntityRequestContext);
  const { navigationStateKey, word, options, nextUrl } = action.payload;
  try {
    let response;
    let normalized;
    if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
      normalized = normalize(
        response.novels.filter((novel) => novel.visible && novel.id),
        Schemas.NOVEL_ARRAY,
      );
    } else {
      const searchWord = buildSearchWord(word, options, { isNovel: true });
      let finalOptions;
      if (options) {
        finalOptions = Object.keys(options)
          .filter(
            (key) =>
              (options[key] || EXPLICIT_FALSE_KEYS.includes(key)) &&
              key !== 'period',
          )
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
          response = yield apply(pixiv, pixiv.searchNovel, [
            searchWord,
            finalOptions,
          ]);
        } else {
          delete finalOptions.sort;
          const previewResponse = yield apply(
            pixiv,
            pixiv.searchNovelPopularPreview,
            [searchWord, finalOptions],
          );
          const regularResponse = yield apply(pixiv, pixiv.searchNovel, [
            searchWord,
            finalOptions,
          ]);
          response = mergeSearchResponses(
            previewResponse,
            regularResponse,
            'novels',
          );
        }
      } else {
        response = yield apply(pixiv, pixiv.searchNovel, [
          searchWord,
          finalOptions,
        ]);
      }
      normalized = normalize(
        response.novels.filter((novel) => novel.visible && novel.id),
        Schemas.NOVEL_ARRAY,
      );
      if (!response.novels || !response.novels.length) {
        // check if keyword is number, if is number, try to search novel by id
        const novelId = /^\s*\d+\s*$/.test(word) ? parseInt(word, 10) : 0;
        if (novelId) {
          try {
            response = yield apply(pixiv, pixiv.novelDetail, [novelId]);
            if (response.novel && response.novel.visible && response.novel.id) {
              normalized = normalize([response.novel], Schemas.NOVEL_ARRAY);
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
      fetchSearchNovelsSuccess(
        normalized.entities,
        normalized.result,
        navigationStateKey,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchSearchNovelsFailure(navigationStateKey));
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchSearchNovels() {
  yield takeLatestPerList(
    SEARCH_NOVELS.REQUEST,
    handleFetchSearchNovels,
    ({ navigationStateKey }) => navigationStateKey,
  );
}
