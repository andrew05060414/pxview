import React from 'react';
import renderer, { act } from 'react-test-renderer';
import {
  Animated,
  Dimensions,
  SafeAreaView,
  StyleSheet,
  Text,
} from 'react-native';
import { TabBar } from 'react-native-tab-view';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import PXBottomSheet from '../../src/components/PXBottomSheet';
import PXHeader from '../../src/components/PXHeader';
import PXTabView from '../../src/components/PXTabView';
import NovelRanking from '../../src/screens/Ranking/NovelRanking';

jest.mock('react-redux', () => ({
  connect: () => (Component) => Component,
}));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({}),
}));
jest.mock('react-native-vector-icons/FontAwesome', () => () => null);
jest.mock('../../src/components/DrawerMenuButton', () => () => null);
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Component) => (props) =>
    <Component {...props} i18n={{}} />,
}));
jest.mock('../../src/screens/Ranking/NovelRankingList', () => () => null);
jest.mock('../../src/screens/Ranking/PastRanking', () => () => null);

// iPhone 16, whose size the app did not know
const DYNAMIC_ISLAND = 59;
const WINDOW = { width: 393, height: 852, scale: 3, fontScale: 1 };

const withInsets = (element) => (
  <SafeAreaInsetsContext.Provider
    value={{ top: DYNAMIC_ISLAND, right: 0, bottom: 34, left: 0 }}
  >
    {element}
  </SafeAreaInsetsContext.Provider>
);

const render = (element) => {
  let tree;
  act(() => {
    tree = renderer.create(withInsets(element));
  });
  return tree;
};

const paddingTopOf = (tree) =>
  StyleSheet.flatten(tree.root.findByType(TabBar).props.style).paddingTop;

describe('space for the status bar on iOS', () => {
  beforeEach(() => {
    jest.spyOn(Dimensions, 'get').mockReturnValue(WINDOW);
  });
  afterEach(() => jest.restoreAllMocks());

  test('tabs without a header start below the Dynamic Island', () => {
    const tree = render(
      <PXTabView
        navigationState={{ index: 0, routes: [{ key: '1', title: 'One' }] }}
        renderScene={() => null}
        onIndexChange={() => {}}
        includeStatusBarPadding
      />,
    );
    expect(paddingTopOf(tree)).toBe(DYNAMIC_ISLAND);
  });

  test('a tab bar of its own starts below the Dynamic Island too', () => {
    const tree = render(
      <PXTabView
        navigationState={{ index: 0, routes: [{ key: '1', title: 'One' }] }}
        renderScene={() => null}
        renderTabBar={() => <Text>tabs</Text>}
        onIndexChange={() => {}}
        includeStatusBarPadding
      />,
    );
    const parents = [];
    for (
      let node = tree.root.findByProps({ children: 'tabs' });
      node;
      node = node.parent
    ) {
      parents.push(StyleSheet.flatten(node.props.style)?.paddingTop);
    }
    expect(parents).toContain(DYNAMIC_ISLAND);
  });

  test('novel ranking has no gap between its header and its tabs', () => {
    const tree = render(
      <NovelRanking
        navigation={{ setOptions: () => {} }}
        route={{ params: { rankingType: 'novel' } }}
      />,
    );
    expect(paddingTopOf(tree)).toBe(0);
  });

  test('a header over a picture covers the status bar and its own row', () => {
    const tree = render(
      <PXHeader absolutePosition darkTheme headerTitle={<Text>1/2</Text>} />,
    );
    // SafeAreaView pads itself by the inset, a height would include that
    const header = tree.root.findByType(SafeAreaView);
    const style = StyleSheet.flatten(header.props.style);
    expect(style).toMatchObject({ position: 'absolute', top: 0 });
    expect(style.height).toBeUndefined();
    expect(style.bottom).toBeUndefined();
    const row = header.findByType(Text).parent;
    expect(StyleSheet.flatten(row.props.style).height).toBe(44);
  });

  test('a bottom sheet stays below the status bar', () => {
    jest.useFakeTimers();
    const tree = render(<PXBottomSheet visible={false} />);
    act(() => tree.update(withInsets(<PXBottomSheet visible />)));
    act(() => jest.advanceTimersByTime(1000));
    const { maxHeight } = StyleSheet.flatten(
      tree.root.findByType(Animated.View).props.style,
    );
    expect(maxHeight.__getValue()).toBe(WINDOW.height - 44 - DYNAMIC_ISLAND);
    jest.useRealTimers();
  });
});
