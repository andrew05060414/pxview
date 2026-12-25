import { normalize } from 'normalizr';
import qs from 'qs';
import { all, apply, call, delay, select } from 'redux-saga/effects';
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
import { getEntityRequestContext } from '../helpers/entityRequest';
import putEntityResponse from './entityResponse';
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
  [RANKING_FOR_UI.DAILY_NOVEL]: 'daily',
  [RANKING_FOR_UI.WEEKLY_NOVEL]: 'weekly',
  [RANKING_FOR_UI.WEEKLY_ROOKIE_NOVEL]: 'rookie',
  [RANKING_FOR_UI.DAILY_MALE_NOVEL]: 'male',
  [RANKING_FOR_UI.DAILY_FEMALE_NOVEL]: 'female',
};
// The website ranks 100 novels, 18 on a page, and refuses a page after these.
const WEB_RANKING_SIZE = 100;
const WEB_RANKING_LAST_PAGE = 6;
const APP_RANKING_PAGE_SIZE = 30;
const NOVEL_DETAIL_BATCH_SIZE = 4;
const NOVEL_DETAIL_BATCH_DELAY_MS = 700;

// Any error fails the page, which can be loaded again: Pixiv's answers do not
// tell for sure that a novel is gone, and the website already leaves out those
// that are.
function* fetchRankedNovel(id) {
  const { novel } = yield apply(pixiv, pixiv.novelDetail, [id]);
  if (String(novel.id) !== id) {
    throw new Error(`Pixiv answered with another novel than ${id}`);
  }
  return novel;
}

// The website only tells ids and ranks. The app API knows the novels, with the
// likes of the user. Its ranking of that day is asked first, for the same ranks:
// at most four requests for a page. Novels it does not have there are asked for
// one by one.
function* fetchRankedNovels(ranking, appMode, date) {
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
      apply(pixiv, pixiv.novelRanking, [{ mode: appMode, offset, date }]),
    ),
  );
  const novels = new Map(
    responses.flatMap((response) =>
      response.novels.map((novel) => [String(novel.id), novel]),
    ),
  );
  const ids = ranking.map(({ novelId }) => String(novelId));
  const missingIds = ids.filter((id) => !novels.has(id));
  for (let i = 0; i < missingIds.length; i += NOVEL_DETAIL_BATCH_SIZE) {
    if (i > 0) {
      yield delay(NOVEL_DETAIL_BATCH_DELAY_MS);
    }
    const batch = missingIds.slice(i, i + NOVEL_DETAIL_BATCH_SIZE);
    const found = yield all(batch.map((id) => call(fetchRankedNovel, id)));
    batch.forEach((id, index) => novels.set(id, found[index]));
  }
  return ids.map((id) => novels.get(id));
}

const isWebRanking = ({ ranking, rankingDate }) =>
  /^\d{4}-\d{2}-\d{2}$/.test(rankingDate) &&
  Array.isArray(ranking) &&
  ranking.every(
    ({ novelId, rank }) =>
      /^\d+$/.test(novelId) &&
      Number.isInteger(rank) &&
      rank >= 1 &&
      rank <= WEB_RANKING_SIZE,
  );

// Its next_url is no url but the page and the day of the ranking, so that a new
// ranking does not continue the one of the day before.
function* fetchNovelRankingByLanguage(rankingMode, language, nextUrl) {
  const { page = 1, date } = qs.parse(nextUrl);
  const body = yield apply(pixiv, pixiv.novelRankingByLanguage, [
    {
      mode: WEB_RANKING_MODES[rankingMode],
      workLang: language.toLowerCase(),
      page: Number(page),
      date,
    },
  ]);
  if (!isWebRanking(body) || (date && body.rankingDate !== date)) {
    throw new Error('Pixiv answered with an unexpected ranking');
  }
  const { ranking, rankingDate } = body;
  const novels = yield call(
    fetchRankedNovels,
    ranking,
    mapRankingMode(rankingMode),
    rankingDate,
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
  const entityRequest = yield select(getEntityRequestContext);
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
    yield putEntityResponse(
      entityRequest,
      fetchRankingSuccess(
        normalized.entities,
        normalized.result,
        rankingMode,
        response.next_url,
      ),
    );
  } catch (err) {
    yield putEntityResponse(entityRequest, fetchRankingFailure(rankingMode));
    yield putEntityResponse(entityRequest, addError(err));
  }
}

export function* watchFetchRanking() {
  yield takeLatestPerList(
    RANKING.REQUEST,
    handleFetchRanking,
    ({ rankingMode }) => rankingMode,
  );
}
