import React from 'react';
import { Platform, StyleSheet, Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import PXTabView from '../../src/components/PXTabView';

const mockNavigators = [];

jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackNavigator: () => ({
    Navigator: (props) => {
      mockNavigators.push(props);
      return null;
    },
    Screen: () => null,
  }),
}));

// The navigators only register screens here, so native modules stay out.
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
jest.mock('../../src/navigations/AppTabNavigator', () => () => null);
jest.mock('../../src/components/Localization', () => ({
  useLocalization: () => ({ i18n: {} }),
  connectLocalization: (Component) => Component,
}));

// Options of the navigators this app used before React Navigation 7. The
// current native stack ignores them silently.
const REMOVED_OPTIONS = [
  'stackAnimation',
  'headerTopInsetEnabled',
  'headerStatusBarHeight',
];

const renderNavigator = (Component) => {
  mockNavigators.length = 0;
  act(() => {
    renderer.create(<Component />);
  });
  const { screenOptions, children } = mockNavigators[0];
  const screens = React.Children.toArray(children).map((child) => child.props);
  return { screenOptions, screens };
};

describe('options of the upgraded navigation libraries', () => {
  beforeAll(() => {
    global.requestIdleCallback = jest.fn();
    global.cancelIdleCallback = jest.fn();
  });

  afterAll(() => {
    delete global.requestIdleCallback;
    delete global.cancelIdleCallback;
  });

  test.each([
    ['AppNavigator', () => require('../../src/navigations/AppNavigator')],
    ['AuthNavigator', () => require('../../src/navigations/AuthNavigator')],
  ])('%s passes no option the native stack dropped', (_name, load) => {
    const { screenOptions, screens } = renderNavigator(load().default);
    const passed = [screenOptions, ...screens.map(({ options }) => options)]
      .flatMap((options) => Object.keys(options))
      .filter((key) => REMOVED_OPTIONS.includes(key));
    expect(passed).toEqual([]);
  });

  test('AppNavigator fades between screens and hides the shadow above tabs', () => {
    const { screenOptions, screens } = renderNavigator(
      require('../../src/navigations/AppNavigator').default,
    );
    // On iOS the default one follows the finger of a back swipe.
    expect(screenOptions.animation).toBe('default');
    const { OS } = Platform;
    Platform.OS = 'android';
    try {
      expect(
        renderNavigator(require('../../src/navigations/AppNavigator').default)
          .screenOptions.animation,
      ).toBe('fade');
    } finally {
      Platform.OS = OS;
    }
    expect(
      screens
        .filter(({ options }) => options.headerShadowVisible === false)
        .map(({ name }) => name),
    ).toEqual(['MyConnection', 'MyCollection', 'MyWorks', 'BrowsingHistory']);
  });

  test('PXTabView applies its label spacing', () => {
    let tree;
    act(() => {
      tree = renderer.create(
        <PXTabView
          navigationState={{ index: 0, routes: [{ key: '1', title: 'One' }] }}
          renderScene={() => null}
          onIndexChange={() => {}}
        />,
      );
    });
    const label = tree.root
      .findAllByType(Text)
      .find((node) => node.props.children === 'One');
    expect(StyleSheet.flatten(label.props.style)).toMatchObject({
      marginVertical: 8,
      marginHorizontal: 0,
    });
  });
});
