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
  illustRelated: jest.fn(),
  novelCommentsV3: jest.fn(),
  novelCommentRepliesV2: jest.fn(),
  novelFollow: jest.fn(),
  novelSeries: jest.fn(),
  illustNew: jest.fn(),
  userRecommended: jest.fn(),
}));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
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
import { watchFetchNewIllusts } from '../../src/common/sagas/newIllusts';
import { watchFetchNovelSeries } from '../../src/common/sagas/novelSeries';
import { watchFetchRecommendedUsers } from '../../src/common/sagas/recommendedUsers';
import { watchFetchRelatedIllusts } from '../../src/common/sagas/relatedIllusts';
import { LocalizationContext } from '../../src/components/Localization/LocalizationProvider';
import LoadFailedView from '../../src/components/LoadFailedView';
import Loader from '../../src/components/Loader';
import NoResult from '../../src/components/NoResult';
import IllustCommentReplies from '../../src/containers/IllustCommentReplies';
import NovelCommentReplies from '../../src/containers/NovelCommentReplies';
import FollowingUserIllusts from '../../src/screens/NewWorks/FollowingUserIllusts';
import FollowingUserNovels from '../../src/screens/NewWorks/FollowingUserNovels';
import NewIllusts from '../../src/screens/NewWorks/NewIllusts';
import IllustComments from '../../src/screens/Shared/IllustComments';
import NovelComments from '../../src/screens/Shared/NovelComments';
import NovelSeries from '../../src/screens/Shared/NovelSeries';
import RecommendedUsers from '../../src/screens/Shared/RecommendedUsers';
import RelatedIllusts from '../../src/screens/Shared/RelatedIllusts';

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

let task;

const startApp = (api) => {
  const requests = [];
  pixiv[api].mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        requests.push({ resolve, reject });
      }),
  );
  const sagaMiddleware = createSagaMiddleware();
  const store = createStore(rootReducer, applyMiddleware(sagaMiddleware));
  task = sagaMiddleware.run(function* watchLists() {
    yield all([
      watchFetchIllustComments(),
      watchFetchIllustCommentReplies(),
      watchFetchNovelComments(),
      watchFetchNovelCommentReplies(),
      watchFetchFollowingUserIllusts(),
      watchFetchFollowingUserNovels(),
      watchFetchRelatedIllusts(),
      watchFetchNovelSeries(),
      watchFetchNewIllusts(),
      watchFetchRecommendedUsers(),
    ]);
  });
  return { store, requests };
};

const mount = async (store, element) => {
  let tree;
  await settle(() => {
    tree = renderer.create(
      <Provider store={store}>
        <LocalizationContext.Provider value={{ i18n: en, lang: 'en' }}>
          {React.cloneElement(element, {
            navigation: { setOptions: () => {} },
            route: { params: {} },
          })}
        </LocalizationContext.Provider>
      </Provider>,
    );
  });
  return tree;
};

const showReplies = (tree) =>
  settle(() => tree.root.findByType('ViewRepliesButton').props.onPress());

afterEach(() => task.cancel());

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
  {
    name: 'related illusts on the detail page',
    element: <RelatedIllusts illustId={1} listKey="related" {...section} />,
    api: 'illustRelated',
    empty: { illusts: [], next_url: null },
  },
  {
    name: 'novel series on the detail page',
    element: <NovelSeries seriesId={1} {...section} />,
    api: 'novelSeries',
    empty: { novels: [], next_url: null },
    emptyView: [],
  },
  {
    name: 'a full novel series',
    element: <NovelSeries seriesId={1} />,
    api: 'novelSeries',
    empty: { novels: [], next_url: null },
    emptyView: [],
  },
  {
    name: 'new illusts',
    element: <NewIllusts />,
    api: 'illustNew',
    empty: { illusts: [], next_url: null },
    emptyView: [],
  },
  {
    name: 'recommended users',
    element: <RecommendedUsers />,
    api: 'userRecommended',
    empty: { user_previews: [], next_url: null },
    emptyView: [],
  },
])('$name', ({ element, open, api, empty, emptyView = [NoResult] }) => {
  it('offers a retry instead of saying that there is nothing', async () => {
    const { store, requests } = startApp(api);
    const tree = await mount(store, element);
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
    expect(shown()).toEqual(emptyView);
    act(() => tree.unmount());
  });
});

describe('opening a work again', () => {
  const element = (
    <RelatedIllusts illustId={1} listKey="related" {...section} />
  );

  it('requests the related illusts that failed to load', async () => {
    const { store, requests } = startApp('illustRelated');
    let tree = await mount(store, element);
    await settle(() => requests[0].reject(new Error('offline')));
    act(() => tree.unmount());

    tree = await mount(store, element);
    expect(requests).toHaveLength(2);
    expect(tree.root.findAllByType(Loader)).toHaveLength(1);
    await settle(() =>
      requests[1].resolve({
        illusts: [{ id: 2, visible: true, tags: [], user: { id: 9 } }],
        next_url: null,
      }),
    );
    expect(tree.root.findAllByType('IllustItem')).toHaveLength(1);
    act(() => tree.unmount());

    tree = await mount(store, element);
    expect(requests).toHaveLength(2);
    act(() => tree.unmount());
  });
});

it('requests a failed novel series again when it is opened again', async () => {
  const { store, requests } = startApp('novelSeries');
  const first = await mount(store, <NovelSeries seriesId={1} {...section} />);
  await settle(() => requests[0].reject(new Error('offline')));
  act(() => first.unmount());
  const second = await mount(store, <NovelSeries seriesId={1} {...section} />);
  expect(requests).toHaveLength(2);
  act(() => second.unmount());
});
