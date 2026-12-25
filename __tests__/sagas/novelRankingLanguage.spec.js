import { runSaga, stdChannel } from 'redux-saga';
import pixiv from '../../src/common/helpers/apiClient';
import { fetchRanking } from '../../src/common/actions/ranking';
import {
  RANKING_FOR_UI,
  NOVEL_RANKING_LANGUAGES,
} from '../../src/common/constants';
import {
  handleFetchRanking,
  watchFetchRanking,
} from '../../src/common/sagas/ranking';

const novel = (id, extra = {}) => ({
  id,
  visible: true,
  title: `novel-${id}`,
  user: { id: 10, name: 'author' },
  ...extra,
});

const { SIMPLIFIED_CHINESE, ALL } = NOVEL_RANKING_LANGUAGES;

const load = async (rankingMode, options, nextUrl) => {
  const dispatch = jest.fn();
  await runSaga(
    { dispatch, getState: () => ({}) },
    handleFetchRanking,
    fetchRanking(rankingMode, options, nextUrl),
  ).toPromise();
  return dispatch.mock.calls[0][0];
};

describe('novel ranking language filtering', () => {
  let webRanking;
  let appRanking;
  let novelDetail;

  // `ranks` are the [rank, id] pairs that the website answers with.
  const answerWith = (...ranks) =>
    webRanking.mockResolvedValue({
      rankingDate: '2026-12-23',
      ranking: ranks.map(([rank, id]) => ({ novelId: String(id), rank })),
    });

  beforeEach(() => {
    webRanking = jest.spyOn(pixiv, 'novelRankingByLanguage');
    appRanking = jest
      .spyOn(pixiv, 'novelRanking')
      .mockResolvedValue({ novels: [] });
    novelDetail = jest
      .spyOn(pixiv, 'novelDetail')
      .mockImplementation(async (id) => ({ novel: novel(Number(id)) }));
  });

  afterEach(() => jest.restoreAllMocks());

  test.each([
    [RANKING_FOR_UI.DAILY_MALE_NOVEL, 'male', 'day_male'],
    [RANKING_FOR_UI.DAILY_FEMALE_NOVEL, 'female', 'day_female'],
    [RANKING_FOR_UI.DAILY_NOVEL, 'daily', 'day'],
    [RANKING_FOR_UI.WEEKLY_NOVEL, 'weekly', 'week'],
    [RANKING_FOR_UI.WEEKLY_ROOKIE_NOVEL, 'rookie', 'week_rookie'],
  ])(
    'shows the novels of the website for %s in its order',
    async (rankingMode, webMode, appMode) => {
      // The male ranking in Simplified Chinese of 2026-12-23.
      answerWith(
        [13, 29960174],
        [36, 29956840],
        [46, 29962698],
        [52, 29950096],
        [79, 29955578],
        [98, 29959614],
        [99, 29960866],
      );
      appRanking.mockImplementation(async ({ offset }) => ({
        novels: {
          0: [novel(1), novel(29960174, { is_bookmarked: true })],
          30: [novel(29962698), novel(29956840), novel(29950096)],
          60: [novel(29955578)],
          90: [novel(29960866)],
        }[offset],
      }));

      const { type, payload } = await load(rankingMode, {
        language: SIMPLIFIED_CHINESE,
      });

      expect(type).toBe('PIXIV/RANKING_SUCCESS');
      expect(payload.items).toEqual([
        29960174, 29956840, 29962698, 29950096, 29955578, 29959614, 29960866,
      ]);
      expect(payload.entities.novels[29960174].is_bookmarked).toBe(true);
      expect(webRanking).toHaveBeenCalledWith({
        mode: webMode,
        workLang: 'zh-cn',
        page: 1,
        date: undefined,
      });
      expect(appRanking.mock.calls.map(([options]) => options)).toEqual(
        [0, 30, 60, 90].map((offset) => ({
          mode: appMode,
          offset,
          date: '2026-12-23',
        })),
      );
      // Only for the novel that the ranking of the app does not have.
      expect(novelDetail.mock.calls).toEqual([['29959614']]);
    },
  );

  test('continues the ranking of the same day until a page is empty', async () => {
    const options = { language: 'ja' };
    const mode = RANKING_FOR_UI.DAILY_MALE_NOVEL;
    answerWith([1, 101]);
    const first = await load(mode, options);
    answerWith([19, 119]);
    const second = await load(mode, options, first.payload.nextUrl);
    answerWith();
    const third = await load(mode, options, second.payload.nextUrl);

    expect(webRanking.mock.calls.map(([query]) => query)).toEqual([
      { mode: 'male', workLang: 'ja', page: 1, date: undefined },
      { mode: 'male', workLang: 'ja', page: 2, date: '2026-12-23' },
      { mode: 'male', workLang: 'ja', page: 3, date: '2026-12-23' },
    ]);
    expect(third.payload.items).toEqual([]);
    expect(third.payload.nextUrl).toBeNull();
  });

  test('does not ask for a page after the 100th novel', async () => {
    answerWith([100, 200]);
    const { payload } = await load(
      RANKING_FOR_UI.DAILY_FEMALE_NOVEL,
      { language: 'ja' },
      'page=6&date=2026-12-23',
    );
    expect(payload.items).toEqual([200]);
    expect(payload.nextUrl).toBeNull();
  });

  test.each([
    ['Please log in again.', 'Unauthorized'],
    ['', 'Rate Limit'],
  ])(
    'fails instead of leaving out a novel when Pixiv answers %j %j',
    async (userMessage, message) => {
      answerWith([1, 101], [2, 102]);
      novelDetail.mockImplementation(async (id) => {
        if (id === '101') {
          throw { error: { user_message: userMessage, message } };
        }
        return { novel: novel(102) };
      });
      const { type } = await load(RANKING_FOR_UI.DAILY_MALE_NOVEL, {
        language: SIMPLIFIED_CHINESE,
      });
      expect(type).toBe('PIXIV/RANKING_FAILURE');
    },
  );

  test('does not put another novel at the rank of the one it asked for', async () => {
    answerWith([1, 101]);
    novelDetail.mockResolvedValue({ novel: novel(102) });
    const { type } = await load(RANKING_FOR_UI.DAILY_MALE_NOVEL, {
      language: SIMPLIFIED_CHINESE,
    });
    expect(type).toBe('PIXIV/RANKING_FAILURE');
  });

  test('knows a novel by its id as a number or as a string', async () => {
    webRanking.mockResolvedValue({
      rankingDate: '2026-12-23',
      ranking: [
        { novelId: 101, rank: 1 },
        { novelId: '102', rank: 2 },
      ],
    });
    appRanking.mockResolvedValue({ novels: [novel(102), novel(101)] });
    const { payload } = await load(RANKING_FOR_UI.DAILY_MALE_NOVEL, {
      language: SIMPLIFIED_CHINESE,
    });
    expect(payload.items).toEqual([101, 102]);
    expect(novelDetail).not.toHaveBeenCalled();
  });

  const page = (extra) => ({
    rankingDate: '2026-12-23',
    ranking: [{ novelId: '101', rank: 1 }],
    ...extra,
  });
  test.each([
    ['another day', page({ rankingDate: '2026-12-24' })],
    ['no day', page({ rankingDate: undefined })],
    ['no ranking', page({ ranking: undefined })],
    ['rank 0', page({ ranking: [{ novelId: '101', rank: 0 }] })],
    ['rank 101', page({ ranking: [{ novelId: '101', rank: 101 }] })],
    ['no id', page({ ranking: [{ rank: 1 }] })],
  ])(
    'refuses a next page with %s before asking for its novels',
    async (_name, body) => {
      webRanking.mockResolvedValue(body);
      const { type } = await load(
        RANKING_FOR_UI.DAILY_MALE_NOVEL,
        { language: SIMPLIFIED_CHINESE },
        'page=2&date=2026-12-23',
      );
      expect(type).toBe('PIXIV/RANKING_FAILURE');
      expect(appRanking).not.toHaveBeenCalled();
      expect(novelDetail).not.toHaveBeenCalled();
    },
  );

  test('keeps the ranking of the app for all languages', async () => {
    appRanking.mockResolvedValue({ novels: [novel(1)], next_url: 'page-2' });
    const { payload } = await load(RANKING_FOR_UI.DAILY_MALE_NOVEL, {
      language: ALL,
    });
    expect(payload.items).toEqual([1]);
    expect(payload.nextUrl).toBe('page-2');
    expect(appRanking.mock.calls).toEqual([[{ mode: 'day_male' }]]);
    expect(webRanking).not.toHaveBeenCalled();
  });

  test.each([
    RANKING_FOR_UI.DAILY_MALE_NOVEL,
    RANKING_FOR_UI.DAILY_FEMALE_NOVEL,
  ])(
    'does not append late all-language results after switching to Simplified Chinese (%s)',
    async (mode) => {
      const channel = stdChannel();
      const dispatch = jest.fn();
      let finishUnfilteredRequest;
      const unfilteredResponse = new Promise((resolve) => {
        finishUnfilteredRequest = resolve;
      });
      appRanking
        .mockReturnValueOnce(unfilteredResponse)
        .mockResolvedValueOnce({ novels: [novel(2)] });
      answerWith([1, 2]);
      const task = runSaga({ channel, dispatch, getState: () => ({}) }, watchFetchRanking);

      try {
        channel.put(fetchRanking(mode, { language: ALL }));
        channel.put(fetchRanking(mode, { language: SIMPLIFIED_CHINESE }));
        finishUnfilteredRequest({ novels: [novel(1)] });
        await new Promise((resolve) => setImmediate(resolve));

        expect(dispatch).toHaveBeenCalledTimes(1);
        expect(dispatch).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'PIXIV/RANKING_SUCCESS',
            payload: expect.objectContaining({ items: [2], rankingMode: mode }),
          }),
        );
      } finally {
        task.cancel();
      }
    },
  );

  test('male and female ranking requests do not cancel each other', async () => {
    const channel = stdChannel();
    const dispatch = jest.fn();
    let finishMaleRequest;
    const maleResponse = new Promise((resolve) => {
      finishMaleRequest = resolve;
    });
    appRanking
      .mockReturnValueOnce(maleResponse)
      .mockResolvedValueOnce({ novels: [novel(2)] });
    const task = runSaga({ channel, dispatch, getState: () => ({}) }, watchFetchRanking);
    const options = { language: ALL };

    try {
      channel.put(fetchRanking(RANKING_FOR_UI.DAILY_MALE_NOVEL, options));
      channel.put(fetchRanking(RANKING_FOR_UI.DAILY_FEMALE_NOVEL, options));
      finishMaleRequest({ novels: [novel(1)] });
      await new Promise((resolve) => setImmediate(resolve));

      const loaded = dispatch.mock.calls.map(([action]) => [
        action.payload.rankingMode,
        action.payload.items,
      ]);
      expect(loaded).toEqual(
        expect.arrayContaining([
          [RANKING_FOR_UI.DAILY_MALE_NOVEL, [1]],
          [RANKING_FOR_UI.DAILY_FEMALE_NOVEL, [2]],
        ]),
      );
      expect(loaded).toHaveLength(2);
    } finally {
      task.cancel();
    }
  });
});
