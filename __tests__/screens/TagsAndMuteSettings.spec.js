import React from 'react';
import renderer, { act } from 'react-test-renderer';

jest.mock('react-redux', () => ({ connect: () => (Component) => Component }));
jest.mock('react-native-paper', () => {
  const ReactLib = require('react');
  return {
    withTheme: (Component) => (props) =>
      ReactLib.createElement(Component, {
        ...props,
        theme: { dark: false, colors: { background: '#fff', primary: '#2e97d8' } },
      }),
    useTheme: () => ({
      dark: false,
      colors: { background: '#fff', primary: '#2e97d8' },
    }),
    Divider: 'Divider',
    TextInput: ReactLib.forwardRef((props, ref) => {
      ReactLib.useImperativeHandle(ref, () => ({ clear: jest.fn() }));
      return ReactLib.createElement('TextInput', props);
    }),
  };
});
jest.mock('react-native-vector-icons/Ionicons', () => 'Ionicons');
jest.mock('react-native-vector-icons/FontAwesome', () => 'FontAwesome');
jest.mock('../../src/components/Localization', () => {
  const ReactLib = require('react');
  return {
    connectLocalization: (Component) => (props) =>
      ReactLib.createElement(Component, {
        ...props,
        i18n: { noMuteUser: 'Empty' },
      }),
  };
});
jest.mock('../../src/components/PXListItem', () => 'PXListItem');
jest.mock('../../src/components/PXThumbnail', () => 'PXThumbnail');
jest.mock('../../src/components/BottomInset', () => () => null);
jest.mock('../../src/components/EmptyStateView', () => 'EmptyStateView');

import TagSettings from '../../src/containers/TagsSettings';
import MuteUsersSettings from '../../src/screens/MyPage/MuteSettings/MuteUsersSettings';

it('adds and removes tags in TagSettings', () => {
  const addTag = jest.fn();
  const removeTag = jest.fn();
  let tree;
  act(() => {
    tree = renderer.create(
      <TagSettings
        items={['alpha', 'beta']}
        textInputPlaceholder="Add tag"
        addTag={addTag}
        removeTag={removeTag}
      />,
    );
  });

  act(() => {
    tree.root.findByType('TextInput').props.onChangeText('gamma');
  });
  act(() => {
    const touchables = tree.root.findAll(
      (node) => typeof node.props.onPress === 'function' && node.props.hitSlop,
    );
    touchables[0].props.onPress();
  });
  expect(addTag).toHaveBeenCalledWith('gamma');

  const rows = tree.root.findAllByType('PXListItem');
  expect(rows.map((row) => row.props.title)).toEqual(['alpha', 'beta']);
  expect(rows.every((row) => row.props.withDivider === false)).toBe(true);

  let removeTree;
  act(() => {
    removeTree = renderer.create(rows[0].props.right());
  });
  act(() => {
    removeTree.root
      .find((node) => typeof node.props.onPress === 'function')
      .props.onPress();
  });
  expect(removeTag).toHaveBeenCalledWith('alpha');
});

it('renders and removes muted users in MuteUsersSettings', () => {
  const removeMuteUser = jest.fn();
  let tree;
  act(() => {
    tree = renderer.create(
      <MuteUsersSettings
        items={[
          {
            id: 1,
            name: 'Alice',
            profile_image_urls: { medium: 'https://example.com/a.png' },
          },
          {
            id: 2,
            name: 'Bob',
            profile_image_urls: { medium: 'https://example.com/b.png' },
          },
        ]}
        navigation={{ push: jest.fn() }}
        removeMuteUser={removeMuteUser}
      />,
    );
  });

  const rows = tree.root.findAllByType('PXListItem');
  expect(rows.map((row) => row.props.title)).toEqual(['Alice', 'Bob']);
  expect(rows.every((row) => row.props.withDivider === false)).toBe(true);

  let removeTree;
  act(() => {
    removeTree = renderer.create(rows[0].props.right());
  });
  act(() => {
    removeTree.root
      .find((node) => typeof node.props.onPress === 'function')
      .props.onPress();
  });
  expect(removeMuteUser).toHaveBeenCalledWith(1);
});
