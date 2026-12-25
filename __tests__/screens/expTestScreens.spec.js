/**
 * Mounts the whole app the way the native launchers do for `test_screen`
 * (MainActivity.kt, AppDelegate.swift, scripts/ios-launch-check.sh).
 */
import React from 'react';
import { AppRegistry } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import DeviceInfo from 'react-native-device-info';
import RNFetchBlob from 'react-native-blob-util';

require('react-native-gesture-handler/jestSetup');

const mockAsyncStorage = {
  getItem: async () => null,
  setItem: async () => {},
  removeItem: async () => {},
  getAllKeys: async () => [],
};
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: mockAsyncStorage,
}));
jest.mock('redux-persist-filesystem-storage', () => ({
  __esModule: true,
  default: mockAsyncStorage,
}));
jest.mock('@react-native-community/netinfo', () =>
  require('@react-native-community/netinfo/jest/netinfo-mock'),
);
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('color', () => () => {
  const color = { alpha: () => color, string: () => '#000' };
  return color;
});
jest.mock('react-navigation-backhandler', () => ({
  AndroidBackHandler: ({ children }) => children,
}));
jest.mock('react-native-localization', () => {
  require('react-native').NativeModules.ReactLocalization = { language: 'en' };
  return jest.requireActual('react-native-localization');
});
jest.mock('react-native-keychain', () => ({}));
jest.mock('react-native-localize', () => ({}));
jest.mock('react-native-zip-archive', () => ({}));
jest.mock('react-native-share', () => ({}));
jest.mock('react-native-webview', () => 'WebView');
jest.mock('react-native-pkce-challenge', () => jest.fn());
jest.mock('react-native-zoom-toolkit', () => ({
  ResumableZoom: ({ children }) => children,
}));
jest.mock('@react-native-camera-roll/camera-roll', () => ({ CameraRoll: {} }));
// polls for ever
jest.mock('react-native-offline', () => ({
  ...jest.requireActual('react-native-offline'),
  networkSaga: function* networkSaga() {},
}));
jest.mock('react-native-bootsplash', () => ({
  hide: jest.fn(async () => {}),
}));
jest.mock('../../src/common/helpers/firebase', () => ({
  disableFirebaseCollectionIfUnconfigured: jest.fn(),
  logScreenView: jest.fn(),
  logEvent: jest.fn(),
}));

let Root;
let RankingList;
let NovelViewer;
let NovelDetailContent;

beforeAll(() => {
  // redux-persist's rehydrate timeout (15 s) must not keep Jest waiting
  const { setTimeout } = global;
  jest
    .spyOn(global, 'setTimeout')
    .mockImplementation((callback, ms, ...args) => {
      const timer = setTimeout(callback, ms, ...args);
      return ms > 1000 ? timer.unref() : timer;
    });
  DeviceInfo.getBundleId = () => 'com.utopia.pxviewr.exp';
  global.requestIdleCallback = jest.fn();
  global.cancelIdleCallback = jest.fn();
  global.fetch = jest.fn(async () => {
    throw new Error('offline');
  });
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  const register = jest.spyOn(AppRegistry, 'registerComponent');
  require('../../src/screens/App/Root');
  RankingList = require('../../src/screens/Ranking/RankingList').default
    .WrappedComponent;
  NovelViewer = require('../../src/components/NovelViewer').default;
  NovelDetailContent = require('../../src/components/NovelDetailContent').default;
  Root = register.mock.calls.find(([name]) => name === 'PxViewR')[1]();
}, 120000);

afterAll(() => {
  jest.restoreAllMocks();
});

const openTestScreen = async (testScreen) => {
  let tree;
  RNFetchBlob.fs.writeFile.mockClear();
  await act(async () => {
    tree = renderer.create(<Root test_screen={testScreen} />, {
      // A native View has an instance when NovelDetail mounts. The test
      // renderer otherwise passes a null host ref, leaving its mount loader
      // visible forever no matter how long a test waits.
      createNodeMock: ({ type }) =>
        testScreen === 'novel_detail' && (type === 'View' || type === 'RCTView')
          ? {}
          : null,
    });
  });
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
  }
  return tree;
};

const getShownScreen = () => {
  const [path, routePath] = RNFetchBlob.fs.writeFile.mock.calls
    .filter(([file]) => file.endsWith('/exp-shown-screen.txt'))
    .at(-1);
  expect(path).toMatch(/\/exp-shown-screen\.txt$/);
  return routePath;
};

// keep in step with scripts/ios-launch-check.sh
test.each([
  [undefined, 'Auth'],
  ['home', 'Main/Recommended'],
  ['home_end', 'Main/Recommended'],
  ['trending', 'Main/Trending'],
  ['ranking_preview', 'Main/RankingPreview'],
  ['new_works', 'Main/NewWorks'],
  ['my_page', 'Main/MyPageTab'],
  ['search', 'SearchResult'],
  ['detail', 'Detail'],
  ['detail_end', 'Detail'],
  ['novel_detail', 'NovelDetail'],
  ['novel_reader', 'NovelReader'],
  ['ranking_end', 'Ranking'],
  ['ranking_dark', 'Ranking'],
  ['settings', 'Settings'],
  ['settings_dark', 'Settings'],
  ['search_settings', 'TrendingSearchSettings'],
  ['images_viewer', 'ImagesViewer'],
  ['backup', 'Backup'],
  ['collection_export', 'CollectionStats'],
])(
  'test screen %s opens without a crash',
  async (testScreen, routeName) => {
    const tree = await openTestScreen(testScreen);

    expect(tree.toJSON()).not.toBeNull();
    expect(getShownScreen()).toBe(routeName);
    if (routeName === 'Ranking') {
      // nothing has loaded this list before
      expect(tree.root.findByType(RankingList).props.items).toHaveLength(30);
    }
    if (routeName === 'NovelDetail') {
      expect(tree.root.findByType(NovelDetailContent).props.item.title).toBe(
        'Exp Test Novel',
      );
    }
    if (routeName === 'NovelReader') {
      const viewer = tree.root.findByType(NovelViewer);
      expect(viewer.props.novelId).toBe(20001);
      expect(JSON.stringify(viewer.props.items)).toContain('Paragraph 40.');
    }
    await act(async () => tree.unmount());
  },
  60000,
);
