import React from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import Pills from '../../src/components/Pills';
import PXTabView from '../../src/components/PXTabView';

const mockTheme = { colors: {} };

jest.mock('react-native-paper', () => ({
  useTheme: () => mockTheme,
  withTheme: (Component) => (props) => (
    <Component {...props} theme={mockTheme} />
  ),
}));
jest.mock('../../src/common/helpers/liquidGlass', () => ({
  __esModule: true,
  default: true,
}));
jest.mock('../../src/components/GlassView', () => 'GlassView');
jest.mock('../../src/components/FloatingTop', () => ({
  FloatingBar: ({ children }) => children,
  TopInsetProvider: ({ children }) => children,
  useFloatingBarHeight: () => [0, () => {}],
  useTopInset: () => 0,
}));
jest.mock('react-native-tab-view', () => ({
  TabView: ({ renderTabBar }) => renderTabBar({}),
  TabBar: 'MockTabBar',
}));

const render = (element) => {
  let tree;
  act(() => {
    tree = renderer.create(element);
  });
  return tree;
};

describe('glass tab label contrast', () => {
  test.each([
    ['light', '#000000', '#ffffff'],
    ['dark', '#ffffff', '#121212'],
  ])('%s uses readable text, not the low-contrast accent', (_, text, background) => {
    mockTheme.colors = { text, background, primary: '#2e97d8' };
    const routes = [
      { key: '1', title: 'First' },
      { key: '2', title: 'Second' },
    ];
    const pills = render(
      <Pills items={routes} selectedIndex={0} onPressItem={() => {}} />,
    );
    const buttons = pills.root.findAllByType(TouchableOpacity);
    expect(buttons.map(({ props }) => props.accessibilityState.selected)).toEqual([true, false]);
    expect(buttons.map(({ props }) => StyleSheet.flatten(props.style).backgroundColor)).toEqual([
      'rgba(127, 127, 127, .2)',
      'transparent',
    ]);
    expect(pills.root.findAllByType(Text).map(({ props }) => StyleSheet.flatten(props.style).color)).toEqual([text, text]);
    const tabs = render(
      <PXTabView
        navigationState={{ index: 0, routes }}
        renderScene={() => null}
        onIndexChange={() => {}}
      />,
    );
    const bar = tabs.root.findByType('MockTabBar');
    expect(bar.props.activeColor).toBe(text);
    expect(bar.props.inactiveColor).toBe(text);
    expect(StyleSheet.flatten(bar.props.indicatorStyle).backgroundColor).toBe('rgba(127, 127, 127, .2)');
    act(() => {
      pills.unmount();
      tabs.unmount();
    });
  });
});
