import { FlatList } from 'react-native';
import { normalize } from 'normalizr';
import DeviceInfo from 'react-native-device-info';
import BootSplash from 'react-native-bootsplash';
import RNFetchBlob from 'react-native-blob-util';
import {
  RANKING_TYPES,
  SCREENS,
  SEARCH_TYPES,
  THEME_TYPES,
} from '../constants';
import { setTheme } from '../actions/theme';
import { fetchNovelDetailSuccess } from '../actions/novelDetail';
import Schemas from '../constants/schemas';
import pixiv from './apiClient';
import { setExpHomeEndProbe } from './expHomeEndProbe';
import {
  AUTH_LOGIN,
  AUTH_REHYDRATE,
  BOOKMARK_LIBRARY,
  ILLUST_DETAIL,
} from '../constants/actionTypes';

export const isExpBuild = () => {
  try {
    return DeviceInfo.getBundleId() === 'com.utopia.pxviewr.exp';
  } catch (e) {
    return false;
  }
};

export const MOCK_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMgAAADIAQMAAACXljzdAAAABlBMVEUhe7LysTQ6xPRhAAAAR0lEQVR42u3WsQ3AMAgEQCQP4JGyukfKAJZs5ZMyG/hoeHH0UJW61lN3ckteRQgh58nbRmY9eX7bhBBynrgLhBDiTySEkB/Zh1+6xIhIhJUAAAAASUVORK5CYII=';

// "novel_detail" and "novel_reader" open this one.
const mockNovel = {
  id: 20001,
  title: 'Exp Test Novel',
  caption: 'A mock novel for exp screen testing without Pixiv.',
  restrict: 0,
  x_restrict: 0,
  image_urls: {
    square_medium: MOCK_PNG,
    medium: MOCK_PNG,
    large: MOCK_PNG,
  },
  user: {
    id: 99999,
    name: 'Exp Artist',
    account: 'exp_artist',
    profile_image_urls: { medium: MOCK_PNG },
    is_followed: false,
  },
  tags: [{ name: 'ExpBuild', translated_name: null }],
  create_date: '2026-10-01T12:00:00+09:00',
  text_length: 4200,
  page_count: 1,
  series: {},
  total_view: 980,
  total_bookmarks: 120,
  is_bookmarked: false,
  visible: true,
};

const MOCK_NOVEL_TEXT = Array.from(
  { length: 40 },
  (_, i) => `Paragraph ${i + 1}. The reader needs enough text to fill a page.`,
).join('\n\n');

export const mockIllust = {
  id: 10001,
  title: 'Exp Test Artwork',
  type: 'illust',
  image_urls: {
    square_medium: MOCK_PNG,
    medium: MOCK_PNG,
    large: MOCK_PNG,
  },
  caption: 'This is a mock illustration for exp screen testing without Pixiv.',
  restrict: 0,
  user: {
    id: 99999,
    name: 'Exp Artist',
    account: 'exp_artist',
    profile_image_urls: {
      medium: MOCK_PNG,
    },
    is_followed: false,
  },
  tags: [
    { name: 'Original', translated_name: '原创' },
    { name: 'Testing', translated_name: '测试' },
    { name: 'ExpBuild', translated_name: '实验构建' },
  ],
  tools: ['Clip Studio Paint'],
  create_date: '2026-09-30T12:00:00+09:00',
  page_count: 1,
  width: 1200,
  height: 1200,
  sanity_level: 2,
  x_restrict: 0,
  series: null,
  meta_single_page: {
    original_image_url: MOCK_PNG,
  },
  meta_pages: [],
  total_view: 12345,
  total_bookmarks: 6789,
  is_bookmarked: false,
  visible: true,
  is_muted: false,
  total_comments: 42,
};

export const mockUser = {
  id: '99999999',
  name: 'Exp Tester',
  account: 'exp_tester',
  profile_image_urls: {
    px_16x16: MOCK_PNG,
    px_50x50: MOCK_PNG,
    px_170x170: MOCK_PNG,
    medium: MOCK_PNG,
  },
  is_premium: true,
  x_restrict: 2,
  is_mail_authorized: true,
};

export const mockBookmarkItems = [
  {
    id: '10001',
    type: 'illust',
    restrict: 'public',
    title: 'Exp Test Artwork',
    tags: ['Original', 'Testing'],
    userId: '99999',
    userName: 'Exp Artist',
    seriesTitle: null,
    createDate: '2026-09-30T12:00:00+09:00',
    totalBookmarks: 6789,
    totalView: 12345,
    textLength: null,
    pageCount: 1,
    xRestrict: 0,
  },
  {
    id: '20001',
    type: 'novel',
    restrict: 'private',
    title: 'Exp Test Novel',
    tags: ['ExpBuild'],
    userId: '99999',
    userName: 'Exp Artist',
    seriesTitle: 'Exp Series',
    createDate: '2026-10-01T12:00:00+09:00',
    totalBookmarks: 120,
    totalView: 980,
    textLength: 4200,
    pageCount: 1,
    xRestrict: 0,
  },
];

// Enough to scroll below the tab bar.
const mockFeed = Array.from({ length: 30 }, (_, i) => ({
  ...mockIllust,
  id: mockIllust.id + i,
  title: `Exp Artwork ${i + 1}`,
}));

let mockTarget;
let mockVariant;
let mockGeneration = 0;
let isEndListSetup = false;

// There are no touches in ios-launch-check.sh. Run the native mount lifecycle
// as usual, then scroll only a vertical list mounted for the current end target.
const openListsAtEnd = () => {
  if (isEndListSetup) return;
  isEndListSetup = true;
  const didMount = FlatList.prototype.componentDidMount;
  FlatList.prototype.componentDidMount = function componentDidMount(...args) {
    if (didMount) didMount.apply(this, args);
    if (
      mockVariant === 'end' &&
      !/^home_end@[a-z0-9]+$/.test(mockTarget) &&
      !this.props.horizontal
    ) {
      const generation = mockGeneration;
      // FlatList itself does not count the room below the floating bars.
      setTimeout(() => {
        // A delayed callback from a previous target must not scroll a later one.
        if (mockGeneration === generation) {
          this.getScrollResponder()?.scrollToEnd({ animated: false });
        }
      }, 2000);
    }
  };
};

// "home_end" is the screen "home" at the end of its list, "home_dark" the same
// screen in the dark theme.
const parseTestScreen = (target) => {
  const [, screen, variant] = /^(.*?)(?:_(end|dark))?$/.exec(
    String(target).toLowerCase().replace(/^(home_end)@[a-z0-9]+$/, '$1'),
  );
  return { screen, variant };
};

let isMockSetup = false;
let mockStore;
const seededStores = new WeakSet();

const setMockTheme = (store) => {
  const name =
    mockVariant === 'dark' ? THEME_TYPES.DARK : THEME_TYPES.LIGHT;
  if (store.getState().theme?.name !== name) {
    store.dispatch(setTheme(name));
  }
};

export const setupExpMockEnvironment = (store, screenTarget) => {
  if (!isExpBuild()) return;
  if (store) mockStore = store;

  // Root mounts can share this module, and App also selects warm-link targets
  // with no store argument. Only the fixtures are one-time setup; the target's
  // variant is not.
  const target = String(screenTarget).toLowerCase();
  if (target !== mockTarget) {
    mockTarget = target;
    mockVariant = parseTestScreen(target).variant;
    mockGeneration += 1;
    setExpHomeEndProbe(target);
  }
  if (mockVariant === 'end') openListsAtEnd();

  if (store && !seededStores.has(store)) {
    seededStores.add(store);
    const logMockUserIn = () =>
      store.dispatch({
        type: AUTH_LOGIN.SUCCESS,
        payload: { user: mockUser, timestamp: Date.now() },
      });
    logMockUserIn();
    setMockTheme(store);
    // The saved state, which is read later, replaces the user and the theme.
    const unsubscribe = store.subscribe(() => {
      const { _persist: persist, auth } = store.getState();
      if (persist?.rehydrated) {
        unsubscribe();
        setMockTheme(store);
        if (!auth.user) {
          logMockUserIn();
        }
      }
    });
    store.dispatch({
      type: AUTH_REHYDRATE.SUCCESS,
    });
    store.dispatch({
      type: 'EXP_POPULATE_MOCK_ENTITIES',
      payload: {
        entities: {
          illusts: {
            [mockIllust.id]: mockIllust,
          },
          users: {
            [mockIllust.user.id]: mockIllust.user,
          },
        },
      },
    });
    store.dispatch({
      type: ILLUST_DETAIL.SUCCESS,
      payload: {
        illustId: mockIllust.id,
        item: mockIllust,
        timestamp: Date.now(),
      },
    });
    // Seed the same normalized entities and detail ID as the real saga.
    // Both the detail and reader routes need the item on their first render,
    // even if a request is still pending.
    const normalizedNovel = normalize(mockNovel, Schemas.NOVEL);
    store.dispatch(
      fetchNovelDetailSuccess(
        normalizedNovel.entities,
        normalizedNovel.result,
        mockNovel.id,
      ),
    );
    store.dispatch({
      type: BOOKMARK_LIBRARY.SYNC_BATCH,
      meta: { userId: mockUser.id },
      payload: { items: mockBookmarkItems },
    });
  } else if (mockStore) {
    setMockTheme(mockStore);
  }

  if (isMockSetup) return;
  isMockSetup = true;
  if (pixiv) {
    // The mock user has no token, and a refused refresh logs out.
    pixiv.refreshAccessToken = () => new Promise(() => {});
    pixiv.illustDetail = async () => ({ illust: mockIllust });
    pixiv.novelDetail = async () => ({ novel: mockNovel });
    pixiv.requestUrl = async () => ({
      error: false,
      body: { id: String(mockNovel.id), content: MOCK_NOVEL_TEXT },
    });
    pixiv.illustRecommended = async () => ({
      illusts: mockFeed,
      next_url: null,
    });
    pixiv.searchIllust = async () => ({
      illusts: [
        mockIllust,
        { ...mockIllust, id: 10003, title: 'Exp Search Result' },
      ],
      next_url: null,
    });
    pixiv.trendingTagsIllust = async () => ({
      trend_tags: mockFeed.map((illust, i) => ({
        tag: `ExpTest${i + 1}`,
        illust,
      })),
    });
    pixiv.illustRanking = async () => ({
      illusts: mockFeed,
      next_url: null,
    });
    pixiv.novelRanking = async () => ({
      novels: [mockNovel],
      next_url: null,
    });
    pixiv.illustFollow = async () => ({
      illusts: mockFeed,
      next_url: null,
    });
    pixiv.userBookmarksIllust = async () => ({
      illusts: [mockIllust],
      next_url: null,
    });
    pixiv.userIllusts = async () => ({
      illusts: [mockIllust],
      next_url: null,
    });
    pixiv.userNovels = async () => ({
      novels: [],
      next_url: null,
    });
  }
};

export const parseTestTarget = (props, url) => {
  if (!isExpBuild()) return null;

  if (props && props.test_screen) {
    return props.test_screen;
  }

  const rawUrl = url || (props && props.initialUrl);
  if (rawUrl) {
    try {
      const match = rawUrl.match(/[?&]screen=([^&#]+)/);
      if (match && match[1]) {
        return decodeURIComponent(match[1]);
      }
    } catch (e) {}
  }

  return null;
};

export const navigateToTestScreen = (navigation, target) => {
  if (!navigation || !target) return;
  const { screen } = parseTestScreen(target);

  switch (screen) {
    case 'home':
      navigation.navigate(SCREENS.Main, { screen: SCREENS.Recommended });
      break;
    case 'trending':
      navigation.navigate(SCREENS.Main, { screen: SCREENS.Trending });
      break;
    case 'ranking_preview':
      navigation.navigate(SCREENS.Main, { screen: SCREENS.RankingPreview });
      break;
    case 'new_works':
      navigation.navigate(SCREENS.Main, { screen: SCREENS.NewWorks });
      break;
    case 'my_page':
      navigation.navigate(SCREENS.Main, { screen: SCREENS.MyPageTab });
      break;
    case 'search':
      navigation.navigate(SCREENS.SearchResult, {
        word: 'ExpTest',
        searchType: SEARCH_TYPES.ILLUST,
      });
      break;
    case 'detail':
      navigation.navigate(SCREENS.Detail, {
        illustId: mockIllust.id,
        items: [mockIllust],
        index: 0,
      });
      break;
    case 'novel_detail':
      navigation.navigate(SCREENS.NovelDetail, {
        novelId: mockNovel.id,
        items: [mockNovel],
        index: 0,
      });
      break;
    case 'novel_reader':
      navigation.navigate(SCREENS.NovelReader, { novelId: mockNovel.id });
      break;
    case 'ranking':
      navigation.navigate(SCREENS.Ranking, {
        rankingType: RANKING_TYPES.ILLUST,
      });
      break;
    case 'settings':
      navigation.navigate(SCREENS.Settings);
      break;
    case 'search_settings':
      navigation.navigate(SCREENS.TrendingSearchSettings);
      break;
    case 'images_viewer':
    case 'imagesviewer':
      navigation.navigate(SCREENS.ImagesViewer, {
        images: [MOCK_PNG],
        item: mockIllust,
        viewerIndex: 0,
      });
      break;
    case 'backup':
      navigation.navigate(SCREENS.Backup);
      break;
    case 'collection_export':
    case 'collectionexport':
      navigation.navigate(SCREENS.CollectionStats);
      break;
    default:
      console.warn('Unknown test screen target:', target);
      break;
  }
};

const getRoutePath = (state) => {
  const route = state && state.routes && state.routes[state.index || 0];
  if (!route) return '';
  return route.state
    ? `${route.name}/${getRoutePath(route.state)}`
    : route.name;
};

let shownScreenReport = Promise.resolve();

// scripts/ios-launch-check.sh cannot see which screen is open, and a Release
// build has no console. It reads this file, which also proves that the app got
// past the splash screen.
export const reportShownScreen = (state) => {
  if (!isExpBuild()) return shownScreenReport;
  const routePath = getRoutePath(state);
  shownScreenReport = shownScreenReport
    .then(() => BootSplash.hide({ fade: true }))
    .then(() =>
      RNFetchBlob.fs.writeFile(
        `${RNFetchBlob.fs.dirs.CacheDir}/exp-shown-screen.txt`,
        routePath,
        'utf8',
      ),
    )
    .catch(() => {});
  return shownScreenReport;
};
