import React, { useState } from 'react';
import renderer, { act } from 'react-test-renderer';
import { Animated, Modal, StyleSheet, Text } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import PXBottomSheet from '../../src/components/PXBottomSheet';

jest.mock('react-native-paper', () => ({
  withTheme: (Component) => (props) =>
    <Component {...props} theme={{ colors: { background: '#fff' } }} />,
}));

describe('PXBottomSheet', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('opens again after it was closed with the Android back button', () => {
    let open;
    const Screen = () => {
      const [visible, setVisible] = useState(false);
      open = () => setVisible(true);
      return (
        <PXBottomSheet visible={visible} onCancel={() => setVisible(false)} />
      );
    };
    let tree;
    act(() => {
      tree = renderer.create(<Screen />);
    });
    const isShown = () => tree.root.findByType(Modal).props.visible;
    const settle = () => act(() => jest.advanceTimersByTime(1000));

    act(() => open());
    settle();
    expect(isShown()).toBe(true);

    act(() => tree.root.findByType(Modal).props.onRequestClose());
    settle();
    expect(isShown()).toBe(false);

    act(() => open());
    settle();
    expect(isShown()).toBe(true);
  });

  test('keeps its last row above the navigation bar', () => {
    let tree;
    const renderSheet = (visible) => (
      <SafeAreaInsetsContext.Provider
        value={{ top: 0, right: 0, bottom: 48, left: 0 }}
      >
        <PXBottomSheet visible={visible}>
          <Text>Cancel</Text>
        </PXBottomSheet>
      </SafeAreaInsetsContext.Provider>
    );
    act(() => {
      tree = renderer.create(renderSheet(false));
    });
    act(() => tree.update(renderSheet(true)));
    const sheet = tree.root.findByType(Animated.View);
    expect(sheet.findAllByType(Text)).toHaveLength(1);
    expect(StyleSheet.flatten(sheet.props.style).paddingBottom).toBe(8 + 48);
  });
});
