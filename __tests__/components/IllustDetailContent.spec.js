import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { createStore } from 'redux';
import { Provider } from 'react-redux';
import IllustDetailContent from '../../src/components/IllustDetailContent';
import UgoiraViewTouchable from '../../src/components/UgoiraViewTouchable';

jest.mock('../../src/components/UgoiraViewTouchable', () => () => null);
jest.mock('../../src/components/PXCacheImageTouchable', () => () => null);
jest.mock('../../src/components/DetailFooter', () => () => null);
jest.mock('../../src/components/TagBottomSheet', () => () => null);

const item = {
  id: 7,
  type: 'ugoira',
  page_count: 1,
  image_urls: { large: 'https://i.pximg.net/7.jpg' },
  tags: [],
  user: { id: 2 },
};

describe('IllustDetailContent', () => {
  const store = createStore(() => ({
    highlightTags: { items: [] },
    muteTags: { items: [] },
    muteUsers: { items: [] },
  }));
  let tree;
  const element = (currentIndex) => (
    <Provider store={store}>
      <IllustDetailContent
        item={item}
        itemIndex={1}
        currentIndex={currentIndex}
      />
    </Provider>
  );
  const isCurrentPage = () =>
    tree.root.findByType(UgoiraViewTouchable).props.isCurrentPage;

  afterEach(() => act(() => tree.unmount()));

  test('tells a ugoira when its page becomes or stops being the current one', () => {
    act(() => {
      tree = renderer.create(element(0));
    });
    expect(isCurrentPage()).toBe(false);
    act(() => tree.update(element(1)));
    expect(isCurrentPage()).toBe(true);
    act(() => tree.update(element(2)));
    expect(isCurrentPage()).toBe(false);
  });

  test('a work opened from a deep link has no index and is current', () => {
    act(() => {
      tree = renderer.create(element(undefined));
    });
    expect(isCurrentPage()).toBe(true);
  });
});
