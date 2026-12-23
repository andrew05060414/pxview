import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Button } from 'react-native-paper';
import { Provider } from 'react-redux';
import { applyMiddleware, createStore } from 'redux';
import createSagaMiddleware from 'redux-saga';
import { all } from 'redux-saga/effects';
import pixiv from '../../src/common/helpers/apiClient';
import Detail from '../../src/screens/Shared/Detail';
import NovelDetail from '../../src/screens/Shared/NovelDetail';
import UserDetail from '../../src/screens/Shared/UserDetail';
import Loader from '../../src/components/Loader';
import LoadFailedView from '../../src/components/LoadFailedView';
import { LocalizationContext } from '../../src/components/Localization/LocalizationProvider';
import rootReducer from '../../src/common/reducers';
import { watchFetchIllustDetail } from '../../src/common/sagas/illustDetail';
import { watchFetchNovelDetail } from '../../src/common/sagas/novelDetail';
import { watchFetchUserDetail } from '../../src/common/sagas/userDetail';
import en from '../../src/common/constants/strings/en.json';

jest.mock('color', () => () => ({ alpha: () => ({ string: () => '#000' }) }));
jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../../src/common/helpers/apiClient', () => ({
  illustDetail: jest.fn(),
  novelDetail: jest.fn(),
  userDetail: jest.fn(),
}));
jest.mock('react-native-offline', () => ({ reducer: () => ({}) }));
jest.mock('../../src/common/helpers/i18n', () => ({
  getLanguage: () => 'en',
}));
jest.mock('../../src/common/helpers/firebase', () => ({ logEvent: jest.fn() }));
jest.mock('react-native-share', () => ({}));
jest.mock('react-native-animatable', () => ({ View: 'AnimatableView' }));
jest.mock('react-navigation-backhandler', () => ({
  AndroidBackHandler: ({ children }) => children,
}));
jest.mock(
  '../../src/components/HOC/enhanceSaveImage',
  () =>
    jest.requireActual('../../src/components/Localization').connectLocalization,
);
jest.mock('../../src/components/PXHeader', () => 'PXHeader');
jest.mock('../../src/components/PXViewPager', () => 'PXViewPager');
jest.mock('../../src/components/PXImage', () => 'PXImage');
jest.mock('../../src/components/PXBottomSheet', () => 'PXBottomSheet');
jest.mock('../../src/components/DetailInfoModal', () => 'DetailInfoModal');
jest.mock('../../src/components/IllustDetailContent', () => 'DetailContent');
jest.mock('../../src/components/NovelDetailContent', () => 'DetailContent');
jest.mock('../../src/components/BookmarkIllustButton', () => 'LikeButton');
jest.mock('../../src/components/BookmarkNovelButton', () => 'LikeButton');

const user = { id: 9, name: 'someone', profile_image_urls: {} };
const work = { id: 1, title: 'work', user, tags: [] };

const DETAIL_SCREENS = [
  {
    name: 'illust detail',
    Screen: Detail,
    params: { illustId: 1 },
    api: 'illustDetail',
    response: { illust: work },
    content: 'PXViewPager',
    getHistory: (state) => state.browsingHistoryIllusts.items,
  },
  {
    name: 'novel detail',
    Screen: NovelDetail,
    params: { novelId: 1 },
    api: 'novelDetail',
    response: { novel: work },
    content: 'PXViewPager',
    getHistory: (state) => state.browsingHistoryNovels.items,
  },
  {
    name: 'user detail',
    Screen: UserDetail,
    params: { userId: 9 },
    api: 'userDetail',
    response: { user, profile: {} },
    content: 'PXImage',
  },
];

describe.each(DETAIL_SCREENS)('$name', (screen) => {
  const { Screen, params, api, response, content, getHistory } = screen;
  let store;
  let task;
  let tree;
  let requests;

  beforeEach(() => {
    requests = [];
    pixiv[api].mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          requests.push({ resolve, reject });
        }),
    );
    const sagaMiddleware = createSagaMiddleware();
    store = createStore(rootReducer, applyMiddleware(sagaMiddleware));
    task = sagaMiddleware.run(function* watchDetails() {
      yield all([
        watchFetchIllustDetail(),
        watchFetchNovelDetail(),
        watchFetchUserDetail(),
      ]);
    });
    act(() => {
      tree = renderer.create(
        <Provider store={store}>
          <LocalizationContext.Provider value={{ i18n: en, lang: 'en' }}>
            <Screen
              navigation={{ goBack: jest.fn(), push: jest.fn() }}
              route={{ key: 'screen', params }}
            />
          </LocalizationContext.Provider>
        </Provider>,
        // the work screens wait for the ref of their root view
        { createNodeMock: () => ({}) },
      );
    });
  });

  afterEach(() => {
    act(() => tree.unmount());
    task.cancel();
  });

  const count = (type) => tree.root.findAllByType(type).length;

  test('shows a loader until the request has finished', async () => {
    expect(count(Loader)).toBe(1);
    expect(count(LoadFailedView)).toBe(0);

    await act(async () => requests[0].resolve(response));
    expect(count(Loader)).toBe(0);
    expect(count(LoadFailedView)).toBe(0);
    expect(count(content)).toBeGreaterThan(0);
  });

  test('offers a retry when the request failed', async () => {
    await act(async () => requests[0].reject(new Error('offline')));
    expect(count(Loader)).toBe(0);
    expect(count('PXHeader')).toBe(1);

    const failedView = tree.root.findByType(LoadFailedView);
    act(() => failedView.findByType(Button).props.onPress());
    expect(requests).toHaveLength(2);
    expect(count(Loader)).toBe(1);
    expect(count(LoadFailedView)).toBe(0);

    await act(async () => requests[1].resolve(response));
    expect(count(LoadFailedView)).toBe(0);
    expect(count(content)).toBeGreaterThan(0);
    if (getHistory) {
      expect(getHistory(store.getState())).toEqual([1]);
    }
  });
});
