import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import {
  NavigationContainer,
  createNavigationContainerRef,
} from '@react-navigation/native';
import { MD2LightTheme, PaperProvider } from 'react-native-paper';
import { Tabs } from 'react-native-screens';
import { SCREENS } from '../../src/common/constants';

jest.mock('../../src/common/helpers/liquidGlass', () => ({
  __esModule: true,
  default: true,
}));
jest.mock('../../src/components/Localization', () => ({
  useLocalization: () => ({ i18n: { ranking: 'Ranking', search: 'Search' } }),
}));
jest.mock('react-native-safe-area-context', () => {
  const ReactLib = require('react');
  const context = jest.requireActual('react-native-safe-area-context');
  return {
    ...context,
    // What iOS measures inside of a tab: the home indicator and the tab bar.
    SafeAreaProvider: ({ children }) =>
      ReactLib.createElement(
        context.SafeAreaInsetsContext.Provider,
        { value: { top: 62, right: 0, bottom: 83, left: 0 } },
        children,
      ),
  };
});

const mockScrollToOffset = jest.fn();
const mockMounted = [];
const mockScreen = (name) => {
  const ReactLib = require('react');
  const useScrollToTop =
    require('../../src/common/hooks/useScrollToTop').default;
  const { useBottomInset } = require('../../src/components/BottomInset');
  const { Text: MockText } = require('react-native');
  const MockScreen = () => {
    const list = ReactLib.useRef({
      scrollToOffset: (options) => mockScrollToOffset(name, options),
    });
    useScrollToTop(list);
    ReactLib.useEffect(() => {
      mockMounted.push(name);
    }, []);
    return ReactLib.createElement(MockText, null, useBottomInset());
  };
  return { __esModule: true, default: MockScreen };
};
jest.mock('../../src/screens/Recommended/Recommended', () => ({}));
jest.mock('../../src/screens/Ranking/RankingPreview', () =>
  mockScreen('RankingPreview'),
);
jest.mock('../../src/screens/Trending/Trending', () => mockScreen('Trending'));
jest.mock('../../src/screens/NewWorks/NewWorks', () => ({}));
jest.mock('../../src/screens/MyPage/MyPage', () => ({}));

describe('tab bar of iOS 26', () => {
  const navigationRef = createNavigationContainerRef();
  let tree;

  const getTabs = () =>
    tree.root.findAllByType(Tabs.Screen).map(({ props }) => props);
  const select = (title, isRepeated) => {
    const { screenKey } = getTabs().find((tab) => tab.title === title);
    act(() => {
      tree.root.findByType(Tabs.Host).props.onTabSelected({
        nativeEvent: {
          selectedScreenKey: screenKey,
          provenance: 1,
          actionOrigin: 'user',
          isRepeated,
        },
      });
      jest.runOnlyPendingTimers();
    });
  };

  beforeAll(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers();
    const AppGlassTabNavigator =
      require('../../src/navigations/AppGlassTabNavigator').default;
    act(() => {
      tree = renderer.create(
        <PaperProvider theme={MD2LightTheme}>
          <NavigationContainer ref={navigationRef}>
            <AppGlassTabNavigator initialRouteName={SCREENS.Trending} />
          </NavigationContainer>
        </PaperProvider>,
      );
    });
  });

  afterAll(() => {
    act(() => tree.unmount());
    jest.useRealTimers();
  });

  test('has all tabs, but mounts only the one that is open', () => {
    expect(getTabs()).toHaveLength(5);
    expect(getTabs().map(({ ios }) => ios.icon.type)).toEqual(
      Array(5).fill('sfSymbol'),
    );
    expect(mockMounted).toEqual(['Trending']);
  });

  test('a screen leaves room for the bar that floats over it', () => {
    expect(tree.root.findByType(Text).props.children).toBe(83);
  });

  test('scrolls to the top only when the open tab is pressed again', () => {
    select('Ranking', false);
    expect(navigationRef.getCurrentRoute().name).toBe(SCREENS.RankingPreview);
    expect(mockScrollToOffset).not.toHaveBeenCalled();

    select('Ranking', true);
    expect(mockScrollToOffset.mock.calls).toEqual([
      ['RankingPreview', { offset: 0, animated: true }],
    ]);
  });
});
