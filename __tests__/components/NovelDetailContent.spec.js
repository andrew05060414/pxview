import React from 'react';
import { Image } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { createStore } from 'redux';
import { Provider } from 'react-redux';
import NovelDetailContent from '../../src/components/NovelDetailContent';
import PXTouchable from '../../src/components/PXTouchable';
import { SCREENS } from '../../src/common/constants';

jest.mock('../../src/components/DetailFooter', () => () => null);
jest.mock('../../src/components/TagBottomSheet', () => () => null);

const item = {
  id: 7,
  page_count: 1,
  image_urls: { medium: 'https://i.pximg.net/7.jpg' },
  tags: [],
  user: { id: 2 },
};

describe('NovelDetailContent', () => {
  test.each([
    [{}, {}, 'Start reading', false],
    [{ pageIndex: 3 }, {}, 'Continue', false],
    [{ page: 2 }, { tenths: 425, updatedAt: 4, completed: false }, 'Continue · 42.5%', false],
    [{ page: 2 }, { tenths: 971, updatedAt: 5, completed: true }, 'Finished · Read again', true],
  ])('overview CTA uses locally verified progress', (place, info, expected, reset) => {
    const navigate = jest.fn();
    const state = {
      highlightTags: { items: [] }, muteTags: { items: [] }, muteUsers: { items: [] },
      readingProgress: { 7: place }, readingProgressInfo: { byId: { 7: info } },
    };
    const store = createStore(() => state);
    const dispatch = jest.spyOn(store, 'dispatch');
    const i18n = { novelStartReading: 'Start reading', novelContinueReading: 'Continue',
      novelReadAgain: 'Finished · Read again' };
    let tree;
    act(() => {
      tree = renderer.create(<Provider store={store}>
        <NovelDetailContent item={item} i18n={i18n} navigation={{ navigate }} />
      </Provider>);
    });
    const button = tree.root.findAll((node) => node.props.testID === 'novel-reading-cta')[0];
    expect(button.props.children).toBe(expected);
    expect(dispatch).not.toHaveBeenCalled();
    act(() => button.props.onPress());
    expect(navigate).toHaveBeenCalledWith(SCREENS.NovelReader, { novelId: 7 });
    expect(dispatch).toHaveBeenCalledTimes(reset ? 1 : 0);
    act(() => tree.unmount());
  });

  test('a cover that cannot be loaded still opens the reader', () => {
    const getSize = jest
      .spyOn(Image, 'getSizeWithHeaders')
      .mockImplementation(() => {});
    const navigate = jest.fn();
    const store = createStore(() => ({
      highlightTags: { items: [] },
      muteTags: { items: [] },
      muteUsers: { items: [] },
    }));
    let tree;
    act(() => {
      tree = renderer.create(
        <Provider store={store}>
          <NovelDetailContent item={item} navigation={{ navigate }} />
        </Provider>,
      );
    });
    act(() => getSize.mock.calls[0][3](new Error('HTTP 403')));
    act(() => tree.root.findByType(PXTouchable).props.onPress());
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(SCREENS.NovelReader, { novelId: 7 });
    // and the cover gets another chance for when the user returns
    expect(getSize).toHaveBeenCalledTimes(2);
    act(() => tree.unmount());
    getSize.mockRestore();
  });
});
