import {
  getBrowsingHistoryIllustsItems,
  getBrowsingHistoryNovelsItems,
} from '../../src/common/selectors';

describe('browsing history selectors orphan id defense (PX-2949 / QA-001)', () => {
  test('getBrowsingHistoryIllustsItems filters orphan ids and survives repeated memoized calls', () => {
    const orphanOnlyState = {
      browsingHistoryIllusts: { items: [101] },
      entities: { illusts: {}, novels: {}, users: {} },
    };
    expect(getBrowsingHistoryIllustsItems(orphanOnlyState)).toEqual([]);
    expect(
      getBrowsingHistoryIllustsItems({
        ...orphanOnlyState,
        browsingHistoryIllusts: { items: [101] },
      }),
    ).toEqual([]);

    const mixedState = {
      browsingHistoryIllusts: { items: [101, 202] },
      entities: {
        illusts: {
          202: { id: 202, user: 7, title: 'Valid Illust', is_bookmarked: false },
        },
        novels: {},
        users: {
          7: { id: 7, name: 'Artist 7', is_followed: false },
        },
      },
    };
    const first = getBrowsingHistoryIllustsItems(mixedState);
    const second = getBrowsingHistoryIllustsItems({
      ...mixedState,
      browsingHistoryIllusts: { items: [101, 202] },
    });
    expect(first).toHaveLength(1);
    expect(first[0].id).toBe(202);
    expect(first[0].user.id).toBe(7);
    expect(second).toBe(first);
  });

  test('getBrowsingHistoryNovelsItems filters orphan ids and survives repeated memoized calls', () => {
    const orphanOnlyState = {
      browsingHistoryNovels: { items: [301] },
      entities: { illusts: {}, novels: {}, users: {} },
    };
    expect(getBrowsingHistoryNovelsItems(orphanOnlyState)).toEqual([]);
    expect(
      getBrowsingHistoryNovelsItems({
        ...orphanOnlyState,
        browsingHistoryNovels: { items: [301] },
      }),
    ).toEqual([]);

    const mixedState = {
      browsingHistoryNovels: { items: [301, 402] },
      entities: {
        illusts: {},
        novels: {
          402: { id: 402, user: 8, title: 'Valid Novel', is_bookmarked: false },
        },
        users: {
          8: { id: 8, name: 'Author 8', is_followed: true },
        },
      },
    };
    const first = getBrowsingHistoryNovelsItems(mixedState);
    const second = getBrowsingHistoryNovelsItems({
      ...mixedState,
      browsingHistoryNovels: { items: [301, 402] },
    });
    expect(first).toHaveLength(1);
    expect(first[0].id).toBe(402);
    expect(first[0].user.id).toBe(8);
    expect(second).toBe(first);
  });

  test('selectors drop items whose user entity is missing to prevent downstream list item crashes', () => {
    const missingUserIllustState = {
      browsingHistoryIllusts: { items: [202] },
      entities: {
        illusts: {
          202: { id: 202, user: 99, title: 'Missing User Illust', is_bookmarked: false },
        },
        novels: {},
        users: {},
      },
    };
    const firstIllust = getBrowsingHistoryIllustsItems(missingUserIllustState);
    const secondIllust = getBrowsingHistoryIllustsItems({
      ...missingUserIllustState,
      browsingHistoryIllusts: { items: [202] },
    });
    expect(firstIllust).toEqual([]);
    expect(secondIllust).toEqual([]);

    const missingUserNovelState = {
      browsingHistoryNovels: { items: [402] },
      entities: {
        illusts: {},
        novels: {
          402: { id: 402, user: 99, title: 'Missing User Novel', is_bookmarked: false },
        },
        users: {},
      },
    };
    const firstNovel = getBrowsingHistoryNovelsItems(missingUserNovelState);
    const secondNovel = getBrowsingHistoryNovelsItems({
      ...missingUserNovelState,
      browsingHistoryNovels: { items: [402] },
    });
    expect(firstNovel).toEqual([]);
    expect(secondNovel).toEqual([]);
  });
});
