import { normalize } from 'normalizr';
import qs from 'qs';
import { all, apply, call, put } from 'redux-saga/effects';
import { fetchRankingSuccess, fetchRankingFailure } from '../actions/ranking';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';
import { RANKING } from '../constants/actionTypes';
import {
  NOVEL_RANKING_LANGUAGES,
  RANKING_FOR_UI,
  RANKING_TYPES,
} from '../constants';
import Schemas from '../constants/schemas';
import takeLatestPerList from './takeLatestPerList';

function mapRankingMode(rankingMode) {
  switch (rankingMode) {
    // Illust
    case RANKING_FOR_UI.DAILY_ILLUST:
      return 'day';
    case RANKING_FOR_UI.DAILY_MALE_ILLUST:
      return 'day_male';
    case RANKING_FOR_UI.DAILY_FEMALE_ILLUST:
      return 'day_female';
    case RANKING_FOR_UI.WEEKLY_ORIGINAL_ILLUST:
      return 'week_original';
    case RANKING_FOR_UI.WEEKLY_ROOKIE_ILLUST:
      return 'week_rookie';
    case RANKING_FOR_UI.WEEKLY_ILLUST:
      return 'week';
    case RANKING_FOR_UI.MONTHLY_ILLUST:
      return 'month';
    // Manga
    case RANKING_FOR_UI.DAILY_MANGA:
      return 'day_manga';
    case RANKING_FOR_UI.WEEKLY_MANGA:
      return 'week_manga';
    case RANKING_FOR_UI.MONTHLY_MANGA:
      return 'month_manga';
    case RANKING_FOR_UI.WEEKLY_ROOKIE_MANGA:
      return 'week_rookie_manga';
    // Novel
    case RANKING_FOR_UI.DAILY_NOVEL:
      return 'day';
    case RANKING_FOR_UI.DAILY_MALE_NOVEL:
      return 'day_male';
    case RANKING_FOR_UI.DAILY_FEMALE_NOVEL:
      return 'day_female';
    case RANKING_FOR_UI.WEEKLY_ROOKIE_NOVEL:
      return 'week_rookie';
    case RANKING_FOR_UI.WEEKLY_NOVEL:
      return 'week';
    default:
      return null;
  }
}

function getRankingType(rankingMode) {
  switch (rankingMode) {
    // Illust
    case RANKING_FOR_UI.DAILY_ILLUST:
    case RANKING_FOR_UI.DAILY_MALE_ILLUST:
    case RANKING_FOR_UI.DAILY_FEMALE_ILLUST:
    case RANKING_FOR_UI.WEEKLY_ORIGINAL_ILLUST:
    case RANKING_FOR_UI.WEEKLY_ROOKIE_ILLUST:
    case RANKING_FOR_UI.WEEKLY_ILLUST:
    case RANKING_FOR_UI.MONTHLY_ILLUST:
    case RANKING_FOR_UI.PAST_ILLUST:
      return RANKING_TYPES.ILLUST;
    // Manga
    case RANKING_FOR_UI.DAILY_MANGA:
    case RANKING_FOR_UI.WEEKLY_MANGA:
    case RANKING_FOR_UI.MONTHLY_MANGA:
    case RANKING_FOR_UI.WEEKLY_ROOKIE_MANGA:
    case RANKING_FOR_UI.PAST_MANGA:
      return RANKING_TYPES.ILLUST;
    // Novel
    case RANKING_FOR_UI.DAILY_NOVEL:
    case RANKING_FOR_UI.DAILY_MALE_NOVEL:
    case RANKING_FOR_UI.DAILY_FEMALE_NOVEL:
    case RANKING_FOR_UI.WEEKLY_ROOKIE_NOVEL:
    case RANKING_FOR_UI.WEEKLY_NOVEL:
    case RANKING_FOR_UI.PAST_NOVEL:
      return RANKING_TYPES.NOVEL;
    default:
      return null;
  }
}

const WEB_RANKING_MODES = {
  [RANKING_FOR_UI.DAILY_MALE_NOVEL]: 'male',
  [RANKING_FOR_UI.DAILY_FEMALE_NOVEL]: 'female',
};
// The website ranks 100 novels, 18 on a page, and refuses a page after these.
const WEB_RANKING_LAST_PAGE = 6;
const APP_RANKING_PAGE_SIZE = 30;
const NOVEL_DETAIL_BATCH_SIZE = 4;

function* fetchRankedNovel(id) {
  try {
    const { novel } = yield apply(pixiv, pixiv.novelDetail, [id]);
    return novel;
  } catch (err) {
    // Pixiv has a message for the user when the novel is deleted or private.
    // Anything else, like too many requests, must not shorten the ranking.
    if (err?.error?.user_message) {
      return null;
    }
    throw err;
  }
}

// The website only tells ids and ranks. The app API knows the novels, with the
// likes of the user. Its own ranking is asked first, for the same ranks: at most
// four requests for a page. Novels it does not have are asked for one by one.
function* fetchRankedNovels(ranking, appMode) {
  const offsets = [
    ...new Set(
      ranking.map(
        ({ rank }) =>
          Math.floor((rank - 1) / APP_RANKING_PAGE_SIZE) *
          APP_RANKING_PAGE_SIZE,
      ),
    ),
  ];
  const responses = yield all(
    offsets.map((offset) =>
      apply(pixiv, pixiv.novelRanking, [{ mode: appMode, offset }]),
    ),
  );
  const novels = new Map(
    responses.flatMap((response) =>
      response.novels.map((novel) => [String(novel.id), novel]),
    ),
  );
  const missingIds = ranking
    .map(({ novelId }) => novelId)
    .filter((id) => !novels.has(id));
  for (let i = 0; i < missingIds.length; i += NOVEL_DETAIL_BATCH_SIZE) {
    const batch = missingIds.slice(i, i + NOVEL_DETAIL_BATCH_SIZE);
    const found = yield all(batch.map((id) => call(fetchRankedNovel, id)));
    batch.forEach((id, index) => novels.set(id, found[index]));
  }
  return ranking.map(({ novelId }) => novels.get(novelId)).filter(Boolean);
}

// Its next_url is no url but the page and the day of the ranking, so that a new
// ranking does not continue the one of the day before.
function* fetchNovelRankingByLanguage(rankingMode, language, nextUrl) {
  const { page = 1, date } = qs.parse(nextUrl);
  const { ranking, rankingDate } = yield apply(
    pixiv,
    pixiv.novelRankingByLanguage,
    [
      {
        mode: WEB_RANKING_MODES[rankingMode],
        workLang: language.toLowerCase(),
        page: Number(page),
        date,
      },
    ],
  );
  const novels = yield call(
    fetchRankedNovels,
    ranking,
    mapRankingMode(rankingMode),
  );
  const nextPage = Number(page) + 1;
  // A page can have less than 18 novels without being the last one.
  const hasNextPage = ranking.length > 0 && nextPage <= WEB_RANKING_LAST_PAGE;
  return {
    novels,
    next_url: hasNextPage
      ? qs.stringify({ page: nextPage, date: rankingDate })
      : null,
  };
}

export function* handleFetchRanking(action) {
  const { rankingMode, options, nextUrl } = action.payload;
  const { language, ...apiOptions } = options || {};
  try {
    const mode = mapRankingMode(rankingMode);
    const rankingType = getRankingType(rankingMode);
    const finalOptions = { ...apiOptions };
    if (mode) {
      finalOptions.mode = mode;
    }
    let response;
    if (language && language !== NOVEL_RANKING_LANGUAGES.ALL) {
      response = yield call(
        fetchNovelRankingByLanguage,
        rankingMode,
        language,
        nextUrl,
      );
    } else if (nextUrl) {
      response = yield apply(pixiv, pixiv.requestUrl, [nextUrl]);
    } else if (rankingType === RANKING_TYPES.NOVEL) {
      response = yield apply(pixiv, pixiv.novelRanking, [finalOptions]);
    } else {
      response = yield apply(pixiv, pixiv.illustRanking, [finalOptions]);
    }
    let normalized;
    if (rankingType === RANKING_TYPES.NOVEL) {
      normalized = normalize(
        response.novels.filter((novel) => novel.visible && novel.id),
        Schemas.NOVEL_ARRAY,
      );
    } else {
      normalized = normalize(
        response.illusts.filter((illust) => illust.visible && illust.id),
        Schemas.ILLUST_ARRAY,
      );
    }
    yield put(
      fetchRankingSuccess(
        normalized.entities,
        normalized.result,
        rankingMode,
        response.next_url,
      ),
    );
  } catch (err) {
    yield put(fetchRankingFailure(rankingMode));
    yield put(addError(err));
  }
}

export function* watchFetchRanking() {
  yield takeLatestPerList(
    RANKING.REQUEST,
    handleFetchRanking,
    ({ rankingMode }) => rankingMode,
  );
}
