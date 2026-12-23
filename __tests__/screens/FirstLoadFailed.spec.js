import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Button } from 'react-native-paper';
import { Provider } from 'react-redux';
import { applyMiddleware, createStore } from 'redux';
import createSagaMiddleware from 'redux-saga';
import { all } from 'redux-saga/effects';

jest.mock('color', () => () => ({ alpha: () => ({ string: () => '#000' }) }));
// react-redux only notifies nested connected components as it does in the app
// if it detects React Native.
jest.mock('react-redux', () => {
  Object.defineProperty(navigator, 'product', { value: 'ReactNative' });
  return jest.requireActual('react-redux');
});
jest.mock('react-native-offline', () => ({ reducer: () => ({}) }));
jest.mock('../../src/common/helpers/i18n', () => ({ getLanguage: () => 'en' }));
jest.mock('../../src/common/helpers/apiClient', () => ({
  illustCommentsV3: jest.fn(),
  illustCommentRepliesV2: jest.fn(),
  illustFollow: jest.fn(),
  novelCommentsV3: jest.fn(),
  novelCommentRepliesV2: jest.fn(),
  novelFollow: jest.fn(),
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ push: jest.fn() }),
  useNavigationState: (selector) => selector({ key: 'tabs' }),
  useScrollToTop: () => {},
}));
jest.mock('react-native-loading-spinner-overlay', () => 'OverlaySpinner');
jest.mock('../../src/components/ViewRepliesButton', () => 'ViewRepliesButton');
jest.mock('../../src/components/IllustItem', () => 'IllustItem');
jest.mock('../../src/components/NovelItem', () => 'NovelItem');

import pixiv from '../../src/common/helpers/apiClient';
import rootReducer from '../../src/common/reducers';
import en from '../../src/common/constants/strings/en.json';
import { watchFetchIllustComments } from '../../src/common/sagas/illustComments';
import { watchFetchIllustCommentReplies } from '../../src/common/sagas/illustCommentReplies';
import { watchFetchNovelComments } from '../../src/common/sagas/novelComments';
import { watchFetchNovelCommentReplies } from '../../src/common/sagas/novelCommentReplies';
import { watchFetchFollowingUserIllusts } from '../../src/common/sagas/followingUserIllusts';
import { watchFetchFollowingUserNovels } from '../../src/common/sagas/followingUserNovels';
import { LocalizationContext } from '../../src/components/Localization/LocalizationProvider';
import LoadFailedView from '../../src/components/LoadFailedView';
import NoResult from '../../src/components/NoResult';
import IllustCommentReplies from '../../src/containers/IllustCommentReplies';
import NovelCommentReplies from '../../src/containers/NovelCommentReplies';
import FollowingUserIllusts from '../../src/screens/NewWorks/FollowingUserIllusts';
import FollowingUserNovels from '../../src/screens/NewWorks/FollowingUserNovels';
import IllustComments from '../../src/screens/Shared/IllustComments';
import NovelComments from '../../src/screens/Shared/NovelComments';

const section = {
  isFeatureInDetailPage: true,
  isDetailPageReady: true,
  maxItems: 6,
};
const noComments = { comments: [], next_url: null };

const settle = (fn) =>
  act(async () => {
    fn();
    await new Promise((resolve) => setImmediate(resolve));
  });

const showReplies = (tree) =>
  settle(() => tree.root.findByType('ViewRepliesButton').props.onPress());

describe.each([
  {
    name: 'illust comments',
    element: <IllustComments illustId={1} authorId={9} />,
    api: 'illustCommentsV3',
    empty: noComments,
  },
  {
    name: 'illust comments on the detail page',
    element: <IllustComments illustId={1} authorId={9} {...section} />,
    api: 'illustCommentsV3',
    empty: noComments,
  },
  {
    name: 'illust comment replies',
    element: <IllustCommentReplies commentId={1} />,
    open: showReplies,
    api: 'illustCommentRepliesV2',
    empty: noComments,
  },
  {
    name: 'novel comments',
    element: <NovelComments novelId={1} authorId={9} />,
    api: 'novelCommentsV3',
    empty: noComments,
  },
  {
    name: 'novel comments on the detail page',
    element: <NovelComments novelId={1} authorId={9} {...section} />,
    api: 'novelCommentsV3',
    empty: noComments,
  },
  {
    name: 'novel comment replies',
    element: <NovelCommentReplies commentId={1} />,
    open: showReplies,
    api: 'novelCommentRepliesV2',
    empty: noComments,
  },
  {
    name: 'illusts of followed users',
    element: <FollowingUserIllusts renderEmpty={() => <NoResult />} />,
    api: 'illustFollow',
    empty: { illusts: [], next_url: null },
  },
  {
    name: 'novels of followed users',
    element: <FollowingUserNovels renderEmpty={() => <NoResult />} />,
    api: 'novelFollow',
    empty: { novels: [], next_url: null },
  },
])('$name', ({ element, open, api, empty }) => {
  it('offers a retry instead of saying that there is nothing', async () => {
    const requests = [];
    pixiv[api].mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          requests.push({ resolve, reject });
        }),
    );
    const sagaMiddleware = createSagaMiddleware();
    const store = createStore(rootReducer, applyMiddleware(sagaMiddleware));
    const task = sagaMiddleware.run(function* watchLists() {
      yield all([
        watchFetchIllustComments(),
        watchFetchIllustCommentReplies(),
        watchFetchNovelComments(),
        watchFetchNovelCommentReplies(),
        watchFetchFollowingUserIllusts(),
        watchFetchFollowingUserNovels(),
      ]);
    });
    let tree;
    await settle(() => {
      tree = renderer.create(
        <Provider store={store}>
          <LocalizationContext.Provider value={{ i18n: en, lang: 'en' }}>
            {React.cloneElement(element, { navigation: {}, route: {} })}
          </LocalizationContext.Provider>
        </Provider>,
      );
    });
    if (open) await open(tree);
    const shown = () =>
      [NoResult, LoadFailedView].filter(
        (type) => tree.root.findAllByType(type).length,
      );
    expect(requests).toHaveLength(1);
    expect(shown()).toEqual([]);

    await settle(() => requests[0].reject(new Error('offline')));
    expect(shown()).toEqual([LoadFailedView]);

    await settle(() =>
      tree.root.findByType(LoadFailedView).findByType(Button).props.onPress(),
    );
    expect(requests).toHaveLength(2);
    expect(shown()).toEqual([]);

    await settle(() => requests[1].resolve(empty));
    expect(shown()).toEqual([NoResult]);

    act(() => tree.unmount());
    task.cancel();
  });
});
