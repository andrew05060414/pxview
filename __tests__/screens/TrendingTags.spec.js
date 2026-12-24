import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { RefreshControl } from 'react-native';
import { Provider } from 'react-redux';
import { applyMiddleware, createStore } from 'redux';
import createSagaMiddleware from 'redux-saga';

jest.mock('react-native-paper', () => ({
  useTheme: () => ({ colors: { background: '#000000' } }),
  withTheme: (Component) => Component,
  Text: 'Text',
  Caption: 'Caption',
}));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ push: jest.fn() }),
  useScrollToTop: () => {},
}));
jest.mock('react-native-offline', () => ({ reducer: (state = {}) => state }));
jest.mock('../../src/common/helpers/i18n', () => ({ getLanguage: () => 'en' }));
jest.mock('../../src/components/PXTouchable', () => 'PXTouchable');
jest.mock('../../src/components/PXImage', () => 'PXImage');
jest.mock('../../src/components/LoadFailedView', () => 'LoadFailedView');
jest.mock('../../src/components/SearchHistory', () => 'SearchHistory');
jest.mock('../../src/common/helpers/apiClient', () => ({
  __esModule: true,
  default: { trendingTagsIllust: jest.fn(), trendingTagsNovel: jest.fn() },
}));

import rootReducer from '../../src/common/reducers';
import pixiv from '../../src/common/helpers/apiClient';
import { setSettings } from '../../src/common/actions/trendingSearchSettings';
import { watchFetchTrendingIllustTags } from '../../src/common/sagas/trendingIllustTags';
import { watchFetchTrendingNovelTags } from '../../src/common/sagas/trendingNovelTags';
import TrendingIllustTags from '../../src/screens/Trending/TrendingIllustTags';
import TrendingNovelTags from '../../src/screens/Trending/TrendingNovelTags';

// The screens select the whole state, which react-redux warns about.
beforeAll(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
afterAll(() => console.warn.mockRestore());

const trendTags = {
  trend_tags: [
    { tag: 'cat', illust: { id: 1, image_urls: {}, user: { id: 2 } } },
  ],
};

describe.each([
  ['illust', TrendingIllustTags, watchFetchTrendingIllustTags],
  ['novel', TrendingNovelTags, watchFetchTrendingNovelTags],
])('trending %s tags after a failed load', (type, Screen, saga) => {
  const request =
    type === 'illust' ? pixiv.trendingTagsIllust : pixiv.trendingTagsNovel;

  it.each([
    ['with images', true],
    ['without images', false],
  ])('can be refreshed and are loaded again on return, %s', async (_, isShow) => {
    request.mockReset();
    request.mockRejectedValue(new Error('offline'));
    const sagaMiddleware = createSagaMiddleware();
    const store = createStore(rootReducer, applyMiddleware(sagaMiddleware));
    sagaMiddleware.run(saga);
    store.dispatch(
      setSettings({ isShowIllustImage: isShow, isShowNovelImage: isShow }),
    );
    const mount = async () => {
      let tree;
      await act(async () => {
        tree = renderer.create(
          <Provider store={store}>
            <Screen />
          </Provider>,
        );
      });
      return tree;
    };

    let tree = await mount();
    expect(request).toHaveBeenCalledTimes(1);
    await act(async () =>
      tree.root.findByType(RefreshControl).props.onRefresh(),
    );
    expect(tree.root.findAllByType(RefreshControl)).toHaveLength(1);
    await act(async () =>
      tree.root.findByType('LoadFailedView').props.onRetry(),
    );
    expect(request).toHaveBeenCalledTimes(3);
    act(() => tree.unmount());

    request.mockClear();
    request.mockResolvedValue(trendTags);
    tree = await mount();
    expect(request).toHaveBeenCalledTimes(1);
    expect(tree.root.findAllByType('PXTouchable')).toHaveLength(1);
    expect(tree.root.findAllByType('LoadFailedView')).toHaveLength(0);
    act(() => tree.unmount());
  });
});
