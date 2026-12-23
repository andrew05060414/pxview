import React from 'react';
import { DeviceEventEmitter } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { Provider as PaperProvider, Snackbar } from 'react-native-paper';
import PXSnackbar from '../../src/components/PXSnackbar';

jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default,
);

describe('PXSnackbar', () => {
  let tree;

  const showToast = (message) =>
    act(() => {
      DeviceEventEmitter.emit('showToast', message);
    });
  // In steps, so that each timer sees the renders caused by the one before.
  const wait = (ms) => {
    for (let passed = 0; passed < ms; passed += 20) {
      act(() => jest.advanceTimersByTime(20));
    }
  };
  const getSnackbar = () => tree.root.findByType(Snackbar);
  const isShown = (message) =>
    getSnackbar().findAll(
      (node) => node.type === 'Text' && node.props.children === message,
    ).length === 1;

  beforeEach(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers();
    act(() => {
      tree = renderer.create(
        <PaperProvider>
          <PXSnackbar />
        </PaperProvider>,
      );
    });
  });

  afterEach(() => {
    act(() => tree.unmount());
    jest.useRealTimers();
  });

  test('keeps a message long enough to read it, then removes it', () => {
    showToast('first');
    wait(2500);
    expect(isShown('first')).toBe(true);
    wait(1500);
    expect(isShown('first')).toBe(false);
  });

  test('gives a message that replaces another one its full time', () => {
    showToast('first');
    wait(2500);
    showToast('second');
    expect(isShown('first')).toBe(false);
    wait(2500);
    expect(isShown('second')).toBe(true);
    wait(1500);
    expect(isShown('second')).toBe(false);
  });

  test('shows a message that arrives while the last one fades out', () => {
    showToast('first');
    // Until the first message is dismissed, but before it has faded out.
    while (getSnackbar().props.visible) {
      wait(20);
    }
    showToast('second');
    wait(1000);
    expect(isShown('second')).toBe(true);
    wait(5000);
    expect(isShown('second')).toBe(false);
  });

  test('lets taps reach what it covers', () => {
    showToast('first');
    const surface = getSnackbar().find(
      (node) => node.type === 'View' && node.props.accessibilityLiveRegion,
    );
    expect(surface.props.pointerEvents).toBe('none');
  });
});
