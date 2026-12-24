import React from 'react';
import { FlatList, RefreshControl, ScrollView, Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { MD2DarkTheme, PaperProvider } from 'react-native-paper';
import FloatingTop, {
  FloatingBar,
  TopInsetList,
  TopInsetView,
} from '../../src/components/FloatingTop';
import PXHeader from '../../src/components/PXHeader';
import PXTabView from '../../src/components/PXTabView';
import HeaderShareButton from '../../src/components/HeaderShareButton';

jest.mock('../../src/common/helpers/liquidGlass', () => ({
  __esModule: true,
  default: true,
}));
jest.mock('@callstack/liquid-glass', () => ({
  LiquidGlassView: 'LiquidGlassView',
}));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({}),
}));

const theme = {
  ...MD2DarkTheme,
  colors: { ...MD2DarkTheme.colors, headerTint: '#fedcba' },
};
const insets = { top: 62, right: 0, bottom: 34, left: 0 };

const render = (element) => {
  let tree;
  act(() => {
    tree = renderer.create(
      <PaperProvider theme={theme}>
        <ThemeProvider value={DefaultTheme}>
          <SafeAreaInsetsContext.Provider value={insets}>
            {element}
          </SafeAreaInsetsContext.Provider>
        </ThemeProvider>
      </PaperProvider>,
    );
  });
  return tree.root;
};

const measureBar = (root, height) =>
  act(() => root.findByType(FloatingBar).props.onChangeHeight(height));

const getPadding = (list) =>
  [list.props.contentContainerStyle]
    .flat()
    .reduce((padding, style) => style?.paddingTop ?? padding, 0);

const list = (
  <TopInsetList>
    <FlatList
      data={[1]}
      renderItem={() => (
        <TopInsetList>
          <ScrollView testID="nested" />
        </TopInsetList>
      )}
      refreshControl={<RefreshControl refreshing={false} />}
    />
  </TopInsetList>
);

beforeAll(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
});

test('a list starts below the bar that floats over it', () => {
  const root = render(<FloatingTop bar={<Text>bar</Text>}>{list}</FloatingTop>);
  measureBar(root, 130);

  const outer = root.findByType(FlatList);
  expect(getPadding(outer)).toBe(130);
  expect(outer.props.refreshControl.props.progressViewOffset).toBe(130);
  expect(outer.props.scrollIndicatorInsets).toEqual({ top: 130 });
  // a list inside of a list is never behind the bar
  expect(getPadding(root.findByProps({ testID: 'nested' }))).toBe(0);
});

test('tabs float below the bar of their page', () => {
  const root = render(
    <FloatingTop bar={null}>
      <PXTabView
        navigationState={{ index: 0, routes: [{ key: '1', title: 'Tab' }] }}
        renderScene={() => list}
        onIndexChange={() => {}}
      />
    </FloatingTop>,
  );
  const [pageBar, tabBar] = root.findAllByType(FloatingBar);
  act(() => pageBar.props.onChangeHeight(110));
  expect(tabBar.props.style.paddingTop).toBe(110);

  act(() => tabBar.props.onChangeHeight(166));
  expect(getPadding(root.findAllByType(FlatList).at(-1))).toBe(166);
});

test('without a tab bar nothing floats over the pages', () => {
  const root = render(
    <PXTabView
      navigationState={{ index: 0, routes: [{ key: '1' }] }}
      renderTabBar={() => null}
      renderScene={() => <Text>page</Text>}
      onIndexChange={() => {}}
    />,
  );
  expect(root.findAllByType(FloatingBar)).toHaveLength(0);
});

test('fixed content moves below the bar as a whole', () => {
  const root = render(
    <FloatingTop bar={null}>
      <TopInsetView testID="page">{list}</TopInsetView>
    </FloatingTop>,
  );
  measureBar(root, 130);

  const [page] = root.findAll(
    ({ type, props }) => type === 'View' && props.testID === 'page',
  );
  expect(page.props.style).toContainEqual({ paddingTop: 130 });
  expect(getPadding(root.findByType(FlatList))).toBe(0);
});

test.each([
  ['the theme', false, '#fedcba'],
  ['a black page', true, '#fff'],
])('the header has the colors of %s', (name, absolutePosition, color) => {
  const root = render(
    <PXHeader
      showBackButton
      absolutePosition={absolutePosition}
      headerRight={<HeaderShareButton />}
    />,
  );
  const icons = root.findAll(
    ({ type, props }) =>
      type !== 'string' && ['chevron-back', 'share'].includes(props.name),
  );
  expect(icons.length).toBeGreaterThanOrEqual(2);
  icons.forEach(({ props }) => expect(props.color).toBe(color));
});
