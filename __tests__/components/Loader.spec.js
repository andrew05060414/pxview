import React from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import Loader from '../../src/components/Loader';

describe('Loader', () => {
  const { NODE_ENV } = process.env;
  let tree;

  const mount = () =>
    act(() => {
      tree = renderer.create(<Loader />);
    });

  afterEach(() => {
    process.env.NODE_ENV = NODE_ENV;
    jest.restoreAllMocks();
  });

  test('runs one loop on the native driver and stops it on unmount', () => {
    const start = jest.fn();
    const stop = jest.fn();
    const loop = jest
      .spyOn(Animated, 'loop')
      .mockImplementation(() => ({ start, stop }));
    process.env.NODE_ENV = 'development'; // the loop is off in tests
    mount();
    expect(loop).toHaveBeenCalledTimes(1);
    // otherwise Animated.loop restarts the animation from JS
    expect(loop.mock.calls[0][0]._isUsingNativeDriver()).toBe(true);
    expect(start).toHaveBeenCalledTimes(1);
    expect(stop).not.toHaveBeenCalled();
    act(() => tree.unmount());
    expect(stop).toHaveBeenCalledTimes(1);
  });

  test('keeps the rhythm of three dots that bounce one after another', () => {
    const progress = new Animated.Value(0);
    jest.spyOn(Animated, 'Value').mockImplementation(() => progress);
    mount();
    const dots = tree.root
      .findAllByType(Animated.View)
      .map(({ props }) => StyleSheet.flatten(props.style));
    const ease = Easing.inOut(Easing.ease);
    for (let ms = 0; ms <= 1200; ms += 10) {
      act(() => progress.setValue(ms / 1200));
      dots.forEach(({ opacity, transform }, index) => {
        // up in 320 ms, down in 320 ms, each dot 160 ms after the previous one
        const height = 1 - Math.abs((ms - index * 160) / 320 - 1);
        const expected = 0.35 + 0.65 * ease(Math.max(0, height));
        expect(Math.abs(opacity.__getValue() - expected)).toBeLessThan(0.01);
        expect(transform[0].scale.__getValue()).toBe(opacity.__getValue());
      });
    }
    act(() => tree.unmount());
  });
});
