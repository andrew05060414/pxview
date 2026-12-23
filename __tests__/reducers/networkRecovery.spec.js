jest.mock('react-native-offline', () => ({ reducer: (state = {}) => state }));
jest.mock('../../src/common/helpers/i18n', () => ({ getLanguage: () => 'en' }));

import rootReducer from '../../src/common/reducers';
import * as actionTypes from '../../src/common/constants/actionTypes';
import recommendedIllusts from '../../src/common/reducers/recommendedIllusts';
import {
  fetchRecommendedIllustsFailure,
  fetchRecommendedIllustsSuccess,
  fetchRecommendedIllusts,
} from '../../src/common/actions/recommendedIllusts';

describe('network recovery reducer state', () => {
  it('clears the previous error when a failed list is retried and succeeds', () => {
    const failed = recommendedIllusts(
      undefined,
      fetchRecommendedIllustsFailure(),
    );
    expect(failed.error).toBe(true);
    expect(failed.loaded).toBe(false);

    const retrying = recommendedIllusts(
      failed,
      fetchRecommendedIllusts(undefined, undefined, true),
    );
    expect(retrying.error).toBe(false);
    expect(retrying.loading).toBe(true);

    const recovered = recommendedIllusts(
      retrying,
      fetchRecommendedIllustsSuccess({}, [], null),
    );
    expect(recovered.error).toBe(false);
    expect(recovered.loaded).toBe(true);
  });
});

describe('a failed next page', () => {
  // One payload that addresses a single list in every reducer, however keyed.
  const payload = {
    illustId: 7,
    novelId: 7,
    commentId: 7,
    seriesId: 7,
    userId: 7,
    navigationStateKey: 7,
    rankingMode: 7,
    followingType: 'PUBLIC',
  };
  const single = (state) => state;
  const keyed = (state) => state[7];
  const lists = [
    ['followingUserIllusts', 'FOLLOWING_USER_ILLUSTS', single],
    ['followingUserNovels', 'FOLLOWING_USER_NOVELS', single],
    ['myPixivIllusts', 'MY_PIXIV_ILLUSTS', single],
    ['myPixivNovels', 'MY_PIXIV_NOVELS', single],
    ['myPrivateBookmarkIllusts', 'MY_PRIVATE_BOOKMARK_ILLUSTS', single],
    ['myPrivateBookmarkNovels', 'MY_PRIVATE_BOOKMARK_NOVELS', single],
    ['newIllusts', 'NEW_ILLUSTS', single],
    ['newMangas', 'NEW_MANGAS', single],
    ['newNovels', 'NEW_NOVELS', single],
    ['ranking', 'RANKING', keyed],
    ['recommendedIllusts', 'RECOMMENDED_ILLUSTS', single],
    ['recommendedMangas', 'RECOMMENDED_MANGAS', single],
    ['recommendedNovels', 'RECOMMENDED_NOVELS', single],
    ['recommendedUsers', 'RECOMMENDED_USERS', single],
    ['relatedIllusts', 'RELATED_ILLUSTS', keyed],
    ['searchIllusts', 'SEARCH_ILLUSTS', keyed],
    ['searchNovels', 'SEARCH_NOVELS', keyed],
    ['searchUsers', 'SEARCH_USERS', keyed],
    ['userBookmarkIllusts', 'USER_BOOKMARK_ILLUSTS', keyed],
    ['userBookmarkNovels', 'USER_BOOKMARK_NOVELS', keyed],
    ['userFollowers', 'USER_FOLLOWERS', keyed],
    ['userFollowing', 'USER_FOLLOWING', (state) => state.PUBLIC[7]],
    ['userIllusts', 'USER_ILLUSTS', keyed],
    ['userMangas', 'USER_MANGAS', keyed],
    ['userMyPixiv', 'USER_MY_PIXIV', keyed],
    ['userNovels', 'USER_NOVELS', keyed],
    ['illustComments', 'ILLUST_COMMENTS', keyed, true],
    ['novelComments', 'NOVEL_COMMENTS', keyed, true],
    ['illustCommentReplies', 'ILLUST_COMMENT_REPLIES', keyed, true],
    ['novelCommentReplies', 'NOVEL_COMMENT_REPLIES', keyed, true],
    ['novelSeries', 'NOVEL_SERIES', keyed, true],
    ['searchUsersAutoComplete', 'SEARCH_USERS_AUTOCOMPLETE', single, true],
  ];

  it.each(lists)('keeps %s loaded', (slice, typeName, getList, isLoadedOnFailure = false) => {
    const types = actionTypes[typeName];
    const run = (state, type, extra) =>
      rootReducer(state, { type, payload: { ...payload, ...extra } });

    let state = run(undefined, types.CLEAR);
    state = run(state, types.REQUEST);
    state = run(state, types.FAILURE);
    expect(getList(state[slice])).toMatchObject({ loading: false, error: true });
    expect(Boolean(getList(state[slice]).loaded)).toBe(isLoadedOnFailure);

    state = run(state, types.REQUEST);
    expect(getList(state[slice]).error).toBe(false);
    state = run(state, types.SUCCESS, { items: [1, 2], nextUrl: 'page-2' });
    state = run(state, types.REQUEST);
    state = run(state, types.FAILURE);
    expect(getList(state[slice])).toMatchObject({
      loading: false,
      loaded: true,
      error: true,
      items: [1, 2],
      nextUrl: 'page-2',
    });
  });
});
