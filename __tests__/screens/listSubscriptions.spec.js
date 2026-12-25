import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import rootReducer from '../../src/common/reducers';
import * as selectors from '../../src/common/selectors';

const mockLists = [];
const mockNavigationSelectors = [];
const mockNavigationState = { key: 'tab-1', index: 0, routes: [] };

// One entry per render of the list; UserList takes its data as userList.
const mockList = ({ data, userList, listKey }) => {
  mockLists.push({ ...(data || userList), listKey });
  return null;
};
jest.mock('../../src/common/helpers/i18n', () => ({ getLanguage: () => 'en' }));
jest.mock('react-native-offline', () => ({
  reducer: (state = { isConnected: true }) => state,
}));
jest.mock('../../src/components/IllustList', () => (props) => mockList(props));
jest.mock('../../src/components/NovelList', () => (props) => mockList(props));
jest.mock('../../src/components/UserList', () => (props) => mockList(props));
jest.mock(
  '../../src/components/SimpleUserList',
  () => (props) => mockList(props),
);
jest.mock('../../src/components/TagList', () => (props) => mockList(props));
jest.mock(
  '../../src/components/SimpleTagList',
  () => (props) => mockList(props),
);
jest.mock('../../src/components/SearchHistory', () => () => null);
jest.mock('../../src/components/Localization', () => ({
  useLocalization: () => ({ i18n: {} }),
}));
jest.mock('react-native-paper', () => ({
  useTheme: () => ({ colors: {} }),
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({}),
  useScrollToTop: () => {},
  useNavigationState: (selector) => {
    mockNavigationSelectors.push(selector);
    return selector(mockNavigationState);
  },
}));
jest.mock('@react-navigation/bottom-tabs', () => ({
  BottomTabBarHeightContext: require('react').createContext(undefined),
}));

const user = (id) => ({ id, is_followed: false });
const work = (id) => ({
  id,
  is_bookmarked: false,
  tags: [{ name: `tag-${id}` }],
  user: 10 + id,
});
const byId = (create, key = 'id') =>
  Object.fromEntries([1, 2].map(create).map((item) => [item[key], item]));

const entities = {
  illusts: byId(work),
  novels: byId(work),
  users: { 11: user(11), 12: user(12) },
  userPreviews: byId((id) => ({ id, user: 10 + id, illusts: [], novels: [] })),
  illustTags: byId((id) => ({ tag: `tag-${id}`, illust: id }), 'tag'),
};

const TAGS = ['tag-1', 'tag-2'];
const LISTS = [
  [
    'Recommended/RecommendedIllusts',
    'recommendedIllusts',
    'getRecommendedIllustsItems',
    () => require('../../src/screens/Recommended/RecommendedIllusts'),
  ],
  [
    'Recommended/RecommendedMangas',
    'recommendedMangas',
    'getRecommendedMangasItems',
    () => require('../../src/screens/Recommended/RecommendedMangas'),
  ],
  [
    'Recommended/RecommendedNovels',
    'recommendedNovels',
    'getRecommendedNovelsItems',
    () => require('../../src/screens/Recommended/RecommendedNovels'),
  ],
  [
    'NewWorks/FollowingUserIllusts',
    'followingUserIllusts',
    'getFollowingUserIllustsItems',
    () => require('../../src/screens/NewWorks/FollowingUserIllusts'),
  ],
  [
    'NewWorks/FollowingUserNovels',
    'followingUserNovels',
    'getFollowingUserNovelsItems',
    () => require('../../src/screens/NewWorks/FollowingUserNovels'),
  ],
  [
    'NewWorks/NewIllusts',
    'newIllusts',
    'getNewIllustsItems',
    () => require('../../src/screens/NewWorks/NewIllusts'),
  ],
  [
    'NewWorks/NewMangas',
    'newMangas',
    'getNewMangasItems',
    () => require('../../src/screens/NewWorks/NewMangas'),
  ],
  [
    'NewWorks/NewNovels',
    'newNovels',
    'getNewNovelsItems',
    () => require('../../src/screens/NewWorks/NewNovels'),
  ],
  [
    'NewWorks/MyPixivIllusts',
    'myPixivIllusts',
    'getMyPixivIllustsItems',
    () => require('../../src/screens/NewWorks/MyPixivIllusts'),
  ],
  [
    'NewWorks/MyPixivNovels',
    'myPixivNovels',
    'getMyPixivNovelsItems',
    () => require('../../src/screens/NewWorks/MyPixivNovels'),
  ],
  [
    'Trending/TrendingIllustTags',
    'trendingIllustTags',
    'getTrendingIllustTagsItems',
    () => require('../../src/screens/Trending/TrendingIllustTags'),
    TAGS,
  ],
  [
    'Trending/TrendingNovelTags',
    'trendingNovelTags',
    'getTrendingNovelTagsItems',
    () => require('../../src/screens/Trending/TrendingNovelTags'),
    TAGS,
  ],
  [
    'Trending/TrendingRecommendedUsers',
    'recommendedUsers',
    'getRecommendedUsersItems',
    () => require('../../src/screens/Trending/TrendingRecommendedUsers'),
  ],
  [
    'Shared/RecommendedUsers',
    'recommendedUsers',
    'getRecommendedUsersItems',
    () => require('../../src/screens/Shared/RecommendedUsers'),
  ],
  [
    'SearchUsersAutoCompleteResult',
    'searchUsersAutoComplete',
    'getSearchUsersAutoCompleteItems',
    () => require('../../src/containers/SearchUsersAutoCompleteResult'),
  ],
];

const SET = 'TEST_SET';
const reducer = (state, action) =>
  action.type === SET
    ? { ...state, ...action.slices }
    : rootReducer(state, action);

describe.each(LISTS)('%s', (_name, slice, selectorName, load, ids = [1, 2]) => {
  let store;
  let tree;

  const set = (slices) => act(() => store.dispatch({ type: SET, slices }));
  const shownItems = () => mockLists[mockLists.length - 1].items;

  beforeEach(() => {
    mockNavigationSelectors.length = 0;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    store = createStore(reducer);
    const Screen = load().default;
    act(() => {
      tree = renderer.create(
        <Provider store={store}>
          <Screen active word="word" options={undefined} />
        </Provider>,
      );
    });
    set({
      entities: { ...store.getState().entities, ...entities },
      muteSettings: { isHideMute: true },
      [slice]: {
        ...store.getState()[slice],
        loading: false,
        loaded: true,
        items: ids,
      },
    });
    expect(shownItems()).toHaveLength(2);
    mockLists.length = 0;
  });

  afterEach(() => act(() => tree.unmount()));

  test('does not render its list for actions of other screens', () => {
    const state = store.getState();
    set({ userDetail: { ...state.userDetail, 7: { loading: true } } });
    set({ illustComments: { 7: { loading: true } } });
    set({
      entities: {
        ...state.entities,
        illusts: { ...state.entities.illusts, 99: work(1) },
        novels: { ...state.entities.novels, 99: work(1) },
      },
    });
    expect(mockLists).toHaveLength(0);
  });

  test('still follows its own state and the mute settings', () => {
    const state = store.getState();
    set({ [slice]: { ...state[slice], refreshing: true } });
    expect(mockLists).toHaveLength(1);

    set({
      muteTags: { ...state.muteTags, items: ['tag-1'] },
      muteUsers: { ...state.muteUsers, items: [{ id: 11 }] },
    });
    expect(mockLists).toHaveLength(2);
    expect(shownItems()).toHaveLength(1);
  });

  test('keeps its list key when another tab is opened', () => {
    set({ [slice]: { ...store.getState()[slice], refreshing: true } });
    // Only the lists of Recommended and New Works have a key.
    expect(mockLists[0].listKey).toBe(
      mockNavigationSelectors.length ? `tab-1-${slice}` : undefined,
    );
    mockNavigationSelectors.forEach((select) => {
      expect(select({ ...mockNavigationState, index: 1 })).toBe(
        select(mockNavigationState),
      );
    });
  });

  test('its selector needs the state only and keeps its result', () => {
    const select = selectors[selectorName];
    const state = store.getState();
    const items = select(state);
    expect(items).toHaveLength(2);
    expect(select(state, { userId: 1 })).toBe(items);
    expect(select({ ...state, entities: { ...state.entities } })).toBe(items);
  });
});
