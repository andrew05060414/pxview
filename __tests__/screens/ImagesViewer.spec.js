import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { createStore } from 'redux';
import { Provider } from 'react-redux';
import ImagesViewer from '../../src/screens/Shared/ImagesViewer';
import PXPhotoView from '../../src/components/PXPhotoView';
import PXTouchable from '../../src/components/PXTouchable';
import { READING_DIRECTION_TYPES } from '../../src/common/constants';

const mockSaveButton = jest.fn(() => null);
jest.mock(
  '../../src/components/HeaderSaveImageButton',
  () => (props) => mockSaveButton(props),
);
jest.mock('../../src/components/PXPhotoView', () => () => null);
jest.mock('../../src/components/PXHeader', () => ({ headerRight }) => headerRight);
jest.mock('../../src/components/PXTabView', () => (props) =>
  props.renderScene({
    route: props.navigationState.routes[props.navigationState.index],
  }),
);

const pages = ['p0.jpg', 'p1.jpg', 'p2.jpg'];
const item = { id: 1, title: 't', type: 'manga', user: { id: 2, name: 'n' } };

const open = (imageReadingDirection, viewerIndex, images = [...pages]) => {
  let tree;
  act(() => {
    tree = renderer.create(
      <Provider
        store={createStore(() => ({
          readingSettings: { imageReadingDirection },
        }))}
      >
        <ImagesViewer route={{ params: { images, item, viewerIndex } }} />
      </Provider>,
    );
  });
  return tree;
};

describe('ImagesViewer', () => {
  test.each([
    [READING_DIRECTION_TYPES.LEFT_TO_RIGHT, 0],
    [READING_DIRECTION_TYPES.LEFT_TO_RIGHT, 2],
    [READING_DIRECTION_TYPES.RIGHT_TO_LEFT, 0],
    [READING_DIRECTION_TYPES.RIGHT_TO_LEFT, 2],
  ])('%s: saves page %i under its own number', (direction, page) => {
    const tree = open(direction, page);
    expect(tree.root.findByType(PXPhotoView).props.uri).toBe(pages[page]);
    expect(mockSaveButton.mock.calls.at(-1)[0]).toMatchObject({
      imageUrls: [pages[page]],
      imageIndex: page,
    });
    act(() => tree.unmount());
  });

  test('leaves the pages in the route params in their order', () => {
    const images = [...pages];
    const tree = open(READING_DIRECTION_TYPES.RIGHT_TO_LEFT, 1, images);
    expect(images).toEqual(pages);
    act(() => tree.unmount());
  });

  test('offers a retry when a page fails to load', () => {
    const tree = open(READING_DIRECTION_TYPES.LEFT_TO_RIGHT, 0);
    act(() => tree.root.findByType(PXPhotoView).props.onError());
    expect(tree.root.findAllByType(PXPhotoView)).toHaveLength(0);
    act(() => tree.root.findByType(PXTouchable).props.onPress());
    expect(tree.root.findAllByType(PXPhotoView)).toHaveLength(1);
    act(() => tree.unmount());
  });
});
