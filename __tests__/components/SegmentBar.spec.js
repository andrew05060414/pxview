import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import {
  MD2DarkTheme,
  MD2LightTheme,
  Provider as PaperProvider,
} from 'react-native-paper';
import SegmentBar from '../../src/components/SegmentBar';

const items = [
  { key: 'a', title: 'First' },
  { key: 'b', title: 'Second' },
];

describe.each([
  ['light', MD2LightTheme],
  ['dark', MD2DarkTheme],
])('SegmentBar in the %s theme', (_name, theme) => {
  it('shows the selection it is given and reports presses', () => {
    const onSelect = jest.fn();
    const render = (selected) => (
      <PaperProvider theme={theme}>
        <SegmentBar items={items} selected={selected} onSelect={onSelect} />
      </PaperProvider>
    );
    let tree;
    act(() => {
      tree = renderer.create(render('a'));
    });
    const tabs = () => tree.root.findAllByType(TouchableOpacity);
    const states = () =>
      tabs().map((tab) => tab.props.accessibilityState.selected);
    const labels = () =>
      tree.root
        .findAllByType(Text)
        .map((label) => StyleSheet.flatten(label.props.style));

    expect(states()).toEqual([true, false]);
    act(() => tabs()[1].props.onPress());
    expect(onSelect.mock.calls).toEqual([['b']]);
    expect(states()).toEqual([true, false]);
    act(() => tree.update(render('b')));
    expect(states()).toEqual([false, true]);

    // readable on both fills: the weight marks the selection, not a color
    expect(labels().map((style) => style.color)).toEqual([
      theme.colors.text,
      theme.colors.text,
    ]);
    expect(labels().map((style) => style.fontWeight)).toEqual([
      undefined,
      '600',
    ]);
    tabs().forEach((tab) => {
      expect(tab.props.accessibilityRole).toBe('tab');
      expect(StyleSheet.flatten(tab.props.style)).toMatchObject({
        minHeight: 44,
        minWidth: 44,
      });
    });
    act(() => tree.unmount());
  });
});
