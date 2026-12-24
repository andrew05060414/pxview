import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { TextInput } from 'react-native';
import PXDropdown from '../../src/components/PXDropdown';

// The preset replaces TextInput by a component that never takes a touch.
jest.unmock('react-native/Libraries/Components/TextInput/TextInput');
jest.mock('color', () => () => ({ alpha: () => ({ string: () => '#000' }) }));
jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('react-native-paper', () => {
  const ReactLib = require('react');
  const Menu = ({ anchor, ...props }) =>
    ReactLib.createElement('Menu', props, anchor);
  Menu.Item = 'MenuItem';
  return { ...jest.requireActual('react-native-paper'), Menu };
});

const isHost = (node) => typeof node.type === 'string';

// The touch goes to the innermost view that is not excluded by pointerEvents
// and wants to be the responder, as on a device.
const tap = (node) => {
  let target = null;
  for (let current = node; current; current = current.parent) {
    if (isHost(current)) {
      const { pointerEvents, onStartShouldSetResponder } = current.props;
      if (pointerEvents === 'none') {
        target = null;
      } else if (!target && onStartShouldSetResponder?.()) {
        target = current;
      }
    }
  }
  act(() => target.props.onClick({ nativeEvent: {} }));
};

describe('PXDropdown', () => {
  test('opens the menu when its text is tapped', () => {
    let tree;
    act(() => {
      tree = renderer.create(
        <PXDropdown
          label="Image name"
          items={[
            { label: 'Work ID', value: 'id' },
            { label: 'Work Title', value: 'title' },
          ]}
          value="title"
          onChange={jest.fn()}
        />,
      );
    });
    const input = tree.root.findByType(TextInput).find(isHost);
    expect(input.props.value ?? input.props.text).toBe('Work Title');
    expect(tree.root.findByType('Menu').props.visible).toBe(false);

    tap(input);
    expect(tree.root.findByType('Menu').props.visible).toBe(true);
    act(() => tree.unmount());
  });
});
