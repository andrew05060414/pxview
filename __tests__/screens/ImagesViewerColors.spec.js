import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { createStore } from 'redux';
import { Provider } from 'react-redux';
import { StyleSheet } from 'react-native';
import {
  MD2DarkTheme,
  MD2LightTheme,
  Provider as PaperProvider,
} from 'react-native-paper';
import ImagesViewer from '../../src/screens/Shared/ImagesViewer';
import PXPhotoView from '../../src/components/PXPhotoView';

jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('../../src/components/HeaderSaveImageButton', () => () => null);
jest.mock('../../src/components/PXPhotoView', () => () => null);
jest.mock('../../src/components/PXHeader', () => () => null);

const item = { id: 1, title: 't', type: 'manga', user: { id: 2, name: 'n' } };

const open = (theme) => {
  let tree;
  act(() => {
    tree = renderer.create(
      <Provider store={createStore(() => ({ readingSettings: {} }))}>
        <PaperProvider theme={theme}>
          <ImagesViewer
            route={{ params: { images: ['p0.jpg'], item, viewerIndex: 0 } }}
          />
        </PaperProvider>
      </Provider>,
    );
  });
  return tree;
};

const getBackground = (instance) => {
  for (let node = instance; node; node = node.parent) {
    const color = StyleSheet.flatten(node.props.style)?.backgroundColor;
    if (color) {
      return color;
    }
  }
  return undefined;
};

describe.each([
  ['light', MD2LightTheme],
  ['dark', MD2DarkTheme],
])('ImagesViewer in the %s theme', (_, theme) => {
  test('shows pictures on black', () => {
    const tree = open(theme);
    expect(getBackground(tree.root.findByType(PXPhotoView))).toBe('#000');
    act(() => tree.unmount());
  });

  test('has a loader and a retry icon that are visible on black', () => {
    const tree = open(theme);
    const [dot] = tree.root.findAllByProps({ testID: 'loader-dot' });
    expect(getBackground(dot)).toBe('#fff');
    act(() => tree.root.findByType(PXPhotoView).props.onError());
    const icon = tree.root.findByType('Icon');
    expect(icon.props.color).toBe('#fff');
    expect(getBackground(icon)).toBe('#000');
    act(() => tree.unmount());
  });
});
