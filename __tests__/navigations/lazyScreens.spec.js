import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import {
  NavigationContainer,
  createNavigationContainerRef,
} from '@react-navigation/native';
import { MD2DarkTheme, MD2LightTheme, PaperProvider } from 'react-native-paper';
import AppNavigator from '../../src/navigations/AppNavigator';
import { SCREENS } from '../../src/common/constants';

// The real navigators with stand-ins for the screens, which note when their
// module is evaluated and when they are mounted.
const mockEvaluated = [];
const mockMounted = [];
const mockScreen = (name) => {
  const ReactLib = require('react');
  const RN = require('react-native');
  mockEvaluated.push(name);
  const MockScreen = () => {
    ReactLib.useEffect(() => {
      mockMounted.push(name);
    }, []);
    return ReactLib.createElement(RN.Text, null, `${name} content`);
  };
  return { __esModule: true, default: MockScreen };
};
jest.mock('../../src/screens/Recommended/Recommended', () =>
  mockScreen('Recommended'),
);
jest.mock('../../src/screens/Ranking/RankingPreview', () =>
  mockScreen('RankingPreview'),
);
jest.mock('../../src/screens/Trending/Trending', () => mockScreen('Trending'));
jest.mock('../../src/screens/NewWorks/NewWorks', () => mockScreen('NewWorks'));
jest.mock('../../src/screens/MyPage/MyPage', () => mockScreen('MyPage'));
jest.mock('../../src/screens/Shared/Detail', () => mockScreen('Detail'));
jest.mock('../../src/screens/Shared/NovelDetail', () =>
  mockScreen('NovelDetail'),
);
jest.mock('react-native-vector-icons/FontAwesome', () => () => null);
jest.mock('react-native-vector-icons/MaterialIcons', () => () => null);
jest.mock('../../src/components/Localization', () => ({
  useLocalization: () => ({ i18n: {} }),
}));

describe('screens are loaded when they are needed', () => {
  const navigationRef = createNavigationContainerRef();
  let idleCallbacks;
  let tree;

  const App = ({ theme }) => (
    <PaperProvider theme={theme}>
      <NavigationContainer ref={navigationRef}>
        <AppNavigator initialRouteName={SCREENS.Trending} />
      </NavigationContainer>
    </PaperProvider>
  );
  const settle = (work) =>
    act(() => {
      work();
      jest.runOnlyPendingTimers();
    });
  const texts = () =>
    tree.root.findAllByType(Text).map(({ props }) => props.children);

  // The tests follow one start of the app, as modules are evaluated once.
  beforeAll(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers();
    idleCallbacks = new Map();
    global.requestIdleCallback = (callback) => {
      const handle = {};
      idleCallbacks.set(handle, callback);
      return handle;
    };
    global.cancelIdleCallback = (handle) => idleCallbacks.delete(handle);
    expect(mockEvaluated).toEqual([]);
    settle(() => {
      tree = renderer.create(<App theme={MD2LightTheme} />);
    });
  });

  afterAll(() => {
    act(() => tree.unmount());
    delete global.requestIdleCallback;
    delete global.cancelIdleCallback;
    jest.useRealTimers();
  });

  test('the first frame loads the start tab only', () => {
    expect(texts()).toContain('Trending content');
    expect(mockEvaluated).toEqual(['Trending']);
  });

  test('the pages of a work load once the app is idle', () => {
    idleCallbacks.forEach((callback) => callback({}));
    expect(mockEvaluated).toEqual(['Trending', 'Detail', 'NovelDetail']);
    expect(mockMounted).toEqual(['Trending']);
  });

  test('a tab loads when it is opened', () => {
    settle(() => navigationRef.navigate(SCREENS.NewWorks));
    expect(texts()).toContain('NewWorks content');
    expect(mockEvaluated.slice(3)).toEqual(['NewWorks']);
  });

  test('a new theme does not mount an open screen again', () => {
    settle(() => navigationRef.navigate(SCREENS.Detail, {}));
    settle(() => tree.update(<App theme={MD2DarkTheme} />));
    expect(texts()).toContain('Detail content');
    expect(mockMounted).toEqual(['Trending', 'NewWorks', 'Detail']);
  });

  test('leaving the app navigator cancels what has not run', () => {
    expect(idleCallbacks.size).toBe(2);
    act(() => tree.update(<PaperProvider />));
    expect(idleCallbacks.size).toBe(0);
  });
});
