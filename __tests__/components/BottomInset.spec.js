import React from 'react';
import renderer, { act } from 'react-test-renderer';
import {
  DeviceEventEmitter,
  FlatList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { FAB, Snackbar } from 'react-native-paper';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { BottomTabBarHeightContext } from '@react-navigation/bottom-tabs';
import BottomInset from '../../src/components/BottomInset';
import CommentList from '../../src/components/CommentList';
import { IllustList } from '../../src/components/IllustList';
import { NovelList } from '../../src/components/NovelList';
import NovelViewer from '../../src/components/NovelViewer';
import PXFab from '../../src/components/PXFab';
import PXSnackbar from '../../src/components/PXSnackbar';

jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Component) => (props) =>
    <Component {...props} i18n={{}} />,
}));
jest.mock('color', () => jest.fn());
jest.mock('../../src/components/IllustItem', () => 'IllustItem');
jest.mock('../../src/components/NovelItem', () => 'NovelItem');

const NAVIGATION_BAR = 48;

const render = (element) => {
  let tree;
  act(() => {
    tree = renderer.create(
      <SafeAreaInsetsContext.Provider
        value={{ top: 0, right: 0, bottom: NAVIGATION_BAR, left: 0 }}
      >
        {element}
      </SafeAreaInsetsContext.Provider>,
    );
  });
  return tree;
};

const bottomOf = (node) => StyleSheet.flatten(node.props.style).bottom;

describe('what floats at the bottom stays clear of the navigation bar', () => {
  test('action button', () => {
    const tree = render(<PXFab icon="heart" />);
    expect(bottomOf(tree.root.findByType(FAB))).toBe(30 + NAVIGATION_BAR);
  });

  test('action button in a tab, where the tab bar covers that space', () => {
    const tree = render(
      <BottomTabBarHeightContext.Provider value={49 + NAVIGATION_BAR}>
        <PXFab icon="heart" />
      </BottomTabBarHeightContext.Provider>,
    );
    expect(bottomOf(tree.root.findByType(FAB))).toBe(30);
  });

  test('message', () => {
    jest.useFakeTimers();
    const tree = render(<PXSnackbar />);
    act(() => DeviceEventEmitter.emit('showToast', 'Saved'));
    expect(bottomOf(tree.root.findByType(Snackbar))).toBe(60 + NAVIGATION_BAR);
    act(() => tree.unmount());
    jest.useRealTimers();
  });

  test('reading progress of a novel', () => {
    jest.useFakeTimers();
    const tree = render(
      <NovelViewer
        novelId={1}
        items={['hello novel']}
        index={0}
        fontSize={16}
        lineHeight={1.6}
        onIndexChange={() => {}}
        onPressPageLink={() => {}}
      />,
    );
    const list = tree.root.findByType(FlatList);
    act(() => {
      list.props.onLayout({ nativeEvent: { layout: { height: 800 } } });
      list.props.onContentSizeChange(360, 3000);
      list.props.onScroll({ nativeEvent: { contentOffset: { y: 1000 } } });
    });
    const pill = tree.root.findAllByProps({ testID: 'novel-progress-label' })[0];
    expect(pill).toBeDefined();
    expect(
      pill.findAllByType(Text).some(({ props }) =>
        [].concat(props.children).join('').endsWith('%'),
      ),
    ).toBe(true);
    expect(pill.props.pointerEvents).toBe('none');
    expect(bottomOf(pill)).toBe(24 + NAVIGATION_BAR);
    act(() => tree.unmount());
    jest.useRealTimers();
  });
});

describe('the last row of a list can be scrolled clear of the navigation bar', () => {
  const data = { items: [], loaded: true, loading: false, refreshing: false };
  const listProps = { data, theme: { colors: {} } };
  const spaceAfter = (element) =>
    render(element)
      .root.findByType(FlatList)
      .findAllByType(BottomInset)
      .map((inset) => StyleSheet.flatten(inset.findByType(View).props.style))
      .map(({ height }) => height);

  test.each([
    ['works', <IllustList {...listProps} />],
    ['novels', <NovelList {...listProps} />],
    ['comments', <CommentList data={data} renderCommentReplies={() => {}} />],
  ])('%s', (_name, list) => {
    expect(spaceAfter(list)).toEqual([NAVIGATION_BAR]);
  });

  test.each([
    ['a few novels', <NovelList {...listProps} maxItems={3} />],
    ['replies to a comment', <CommentList data={data} />],
  ])('%s in the middle of a page get no extra space', (_name, list) => {
    expect(spaceAfter(list)).toEqual([]);
  });
});
