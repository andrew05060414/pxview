import path from 'path';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import AppNavigator from '../../src/navigations/AppNavigator';
import AppTabNavigator from '../../src/navigations/AppTabNavigator';
import { SCREENS } from '../../src/common/constants';

const mockNavigators = [];
// A declaration, because the imports above already call it.
function mockCreateNavigator() {
  return {
    Navigator: (props) => {
      mockNavigators.push(props);
      return null;
    },
    Screen: () => null,
  };
}
jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackNavigator: mockCreateNavigator,
}));
jest.mock('@react-navigation/bottom-tabs', () => ({
  createBottomTabNavigator: mockCreateNavigator,
}));

// The screens are only loaded here, so native modules stay out.
jest.mock('react-native-webview', () => 'WebView');
jest.mock('react-native-share', () => ({}));
jest.mock('react-navigation-backhandler', () => ({}));
jest.mock('color', () => jest.fn());
jest.mock('react-native-localize', () => ({}));
jest.mock('../../src/common/helpers/firebase', () => ({}));
jest.mock('@react-native-camera-roll/camera-roll', () => ({}));
jest.mock('react-native-zip-archive', () => ({}));
jest.mock('react-native-zoom-toolkit', () => ({}));
jest.mock('react-native-pkce-challenge', () => jest.fn());
jest.mock('@react-native-async-storage/async-storage', () => ({}));
jest.mock('../../src/components/Localization', () => ({
  useLocalization: () => ({ i18n: {} }),
  connectLocalization: (Component) => Component,
}));

const SCREENS_DIR = path.join(__dirname, '../../src/screens');

// Files below src/screens that were evaluated so far.
const evaluatedScreens = () =>
  Object.keys(require.cache)
    .filter((file) => file.startsWith(SCREENS_DIR + path.sep))
    .map((file) => path.relative(SCREENS_DIR, file).split(path.sep).join('/'))
    .sort();

const registeredScreens = (Navigator) => {
  mockNavigators.length = 0;
  act(() => {
    renderer.create(<Navigator />);
  });
  return React.Children.toArray(mockNavigators[0].children).map(
    ({ props }) => props,
  );
};

const isComponent = (value) =>
  typeof value === 'function' ||
  (typeof value === 'object' && value !== null && Boolean(value.$$typeof));

describe('modules of the screens', () => {
  let stackScreens;
  let tabScreens;

  beforeAll(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    global.requestIdleCallback = jest.fn();
    global.cancelIdleCallback = jest.fn();
    stackScreens = registeredScreens(AppNavigator);
    tabScreens = registeredScreens(AppTabNavigator);
  });

  afterAll(() => {
    delete global.requestIdleCallback;
    delete global.cancelIdleCallback;
  });

  test('registering the screens evaluates none of them', () => {
    expect(evaluatedScreens()).toEqual([]);
  });

  test('the default start tab pulls in no other screen', () => {
    tabScreens.find(({ name }) => name === SCREENS.Recommended).getComponent();
    expect(evaluatedScreens()).toEqual([
      'Recommended/Recommended.js',
      'Recommended/RecommendedIllusts.js',
      'Recommended/RecommendedMangas.js',
      'Recommended/RecommendedNovels.js',
    ]);
  });

  test('every screen resolves to one component', () => {
    const lazy = [...tabScreens, ...stackScreens].filter(
      ({ getComponent }) => getComponent,
    );
    // Main renders the tabs and is the only screen that is always needed.
    expect(lazy).toHaveLength(tabScreens.length + stackScreens.length - 1);
    expect(stackScreens.find(({ name }) => name === SCREENS.Main)).toEqual(
      expect.objectContaining({ children: expect.any(Function) }),
    );
    expect(
      lazy
        .filter(
          ({ getComponent }) =>
            !isComponent(getComponent()) || getComponent() !== getComponent(),
        )
        .map(({ name }) => name),
    ).toEqual([]);
  });
});
