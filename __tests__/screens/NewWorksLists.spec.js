import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { FlatList, RefreshControl } from 'react-native';
import { Provider } from 'react-redux';
import { applyMiddleware, createStore } from 'redux';
import createSagaMiddleware from 'redux-saga';

jest.mock('react-native-paper', () => ({
  useTheme: () => ({ colors: { background: '#000000' } }),
  withTheme: (Component) => Component,
  Text: 'Text',
  Caption: 'Caption',
}));
jest.mock('@react-navigation/native', () => {
  const state = { key: 'tabs' };
  return {
    ...jest.requireActual('@react-navigation/native'),
    useNavigation: () => ({ push: jest.fn() }),
    useNavigationState: (selector) => selector(state),
    useScrollToTop: () => {},
  };
});
jest.mock('react-native-offline', () => ({ reducer: (state = {}) => state }));
jest.mock('../../src/common/helpers/i18n', () => ({ getLanguage: () => 'en' }));
jest.mock('../../src/components/IllustItem', () => 'IllustItem');
jest.mock('../../src/components/NovelItem', () => 'NovelItem');
jest.mock('../../src/components/LoadFailedView', () => 'LoadFailedView');
jest.mock('../../src/components/ViewMoreButton', () => 'ViewMoreButton');
jest.mock('../../src/components/SearchHistory', () => 'SearchHistory');
jest.mock(
  '../../src/containers/FollowButtonContainer',
  () => 'FollowButtonContainer',
);
jest.mock('../../src/common/helpers/apiClient', () => ({
  __esModule: true,
  default: { illustNew: jest.fn(), requestUrl: jest.fn() },
}));

import rootReducer from '../../src/common/reducers';
import pixiv from '../../src/common/helpers/apiClient';
import * as actionTypes from '../../src/common/constants/actionTypes';
import { watchFetchNewIllusts } from '../../src/common/sagas/newIllusts';
import FollowingUserIllusts from '../../src/screens/NewWorks/FollowingUserIllusts';
import FollowingUserNovels from '../../src/screens/NewWorks/FollowingUserNovels';
import MyPixivIllusts from '../../src/screens/NewWorks/MyPixivIllusts';
import MyPixivNovels from '../../src/screens/NewWorks/MyPixivNovels';
import NewIllusts from '../../src/screens/NewWorks/NewIllusts';
import NewMangas from '../../src/screens/NewWorks/NewMangas';
import NewNovels from '../../src/screens/NewWorks/NewNovels';
import RecommendedUsers from '../../src/screens/Shared/RecommendedUsers';
import TrendingIllustTags from '../../src/screens/Trending/TrendingIllustTags';
import TrendingNovelTags from '../../src/screens/Trending/TrendingNovelTags';
import TrendingRecommendedUsers from '../../src/screens/Trending/TrendingRecommendedUsers';

const { NEW_ILLUSTS } = actionTypes;

const flush = () => act(async () => {});

const createTestStore = (saga) => {
  const actions = [];
  const sagaMiddleware = createSagaMiddleware();
  const store = createStore(
    rootReducer,
    applyMiddleware(sagaMiddleware, () => (next) => (action) => {
      actions.push(action);
      return next(action);
    }),
  );
  if (saga) sagaMiddleware.run(saga);
  return { store, actions };
};

const mount = async (store, element) => {
  let tree;
  await act(async () => {
    tree = renderer.create(<Provider store={store}>{element}</Provider>);
  });
  return tree;
};

const page = (ids, nextUrl) => ({
  illusts: ids.map((id) => ({
    id,
    visible: true,
    tags: [],
    user: { id: 9 },
  })),
  next_url: nextUrl,
});

// The screens select the whole state, which react-redux warns about.
beforeAll(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
afterAll(() => console.warn.mockRestore());

beforeEach(() => {
  pixiv.illustNew.mockReset();
  pixiv.requestUrl.mockReset();
});

describe('failed requests on New works', () => {
  it('keeps the loaded works and the mounted list, and can load the page again', async () => {
    pixiv.illustNew.mockResolvedValue(page([1, 2, 3], 'page-2'));
    pixiv.requestUrl.mockRejectedValueOnce(new Error('offline'));
    const { store, actions } = createTestStore(watchFetchNewIllusts);
    const tree = await mount(store, <NewIllusts active />);
    const list = tree.root.findByType(FlatList);
    actions.length = 0;

    await act(async () => list.props.onEndReached());
    await flush();

    expect(
      actions
        .map(({ type }) => type)
        .filter((type) => Object.values(NEW_ILLUSTS).includes(type)),
    ).toEqual([NEW_ILLUSTS.REQUEST, NEW_ILLUSTS.FAILURE]);
    expect(tree.root.findByType(FlatList).instance === list.instance).toBe(
      true,
    );
    expect(list.props.data.map(({ id }) => id)).toEqual([1, 2, 3]);

    pixiv.requestUrl.mockResolvedValueOnce(page([4], null));
    await act(async () => {
      list.props.onScroll({ nativeEvent: { contentOffset: { y: 100 } } });
      list.props.onEndReached();
    });
    await flush();

    expect(pixiv.requestUrl.mock.calls).toEqual([['page-2'], ['page-2']]);
    expect(list.props.data.map(({ id }) => id)).toEqual([1, 2, 3, 4]);
    expect(pixiv.illustNew).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  it('does not repeat a failed first load until the user pulls to refresh', async () => {
    pixiv.illustNew.mockRejectedValue(new Error('offline'));
    const { store } = createTestStore(watchFetchNewIllusts);
    const tree = await mount(store, <NewIllusts active />);
    await flush();
    expect(pixiv.illustNew).toHaveBeenCalledTimes(1);

    pixiv.illustNew.mockResolvedValue(page([1], null));
    await act(async () =>
      tree.root.findByType(FlatList).props.refreshControl.props.onRefresh(),
    );
    await flush();
    expect(pixiv.illustNew).toHaveBeenCalledTimes(2);
    expect(tree.root.findByType(FlatList).props.data).toHaveLength(1);
    act(() => tree.unmount());
  });
});

describe.each([
  ['FollowingUserIllusts', FollowingUserIllusts, 'FOLLOWING_USER_ILLUSTS'],
  ['FollowingUserNovels', FollowingUserNovels, 'FOLLOWING_USER_NOVELS'],
  ['MyPixivIllusts', MyPixivIllusts, 'MY_PIXIV_ILLUSTS'],
  ['MyPixivNovels', MyPixivNovels, 'MY_PIXIV_NOVELS'],
  ['NewIllusts', NewIllusts, 'NEW_ILLUSTS'],
  ['NewMangas', NewMangas, 'NEW_MANGAS'],
  ['NewNovels', NewNovels, 'NEW_NOVELS'],
  ['RecommendedUsers', RecommendedUsers, 'RECOMMENDED_USERS'],
  ['TrendingRecommendedUsers', TrendingRecommendedUsers, 'RECOMMENDED_USERS'],
  ['TrendingIllustTags', TrendingIllustTags, 'TRENDING_ILLUST_TAGS'],
  ['TrendingNovelTags', TrendingNovelTags, 'TRENDING_NOVEL_TAGS'],
])('pull to refresh on %s', (_name, Screen, typeName) => {
  const types = actionTypes[typeName];

  it('sends one request and keeps showing the refresh indicator', async () => {
    const { store, actions } = createTestStore();
    const requests = () => actions.filter(({ type }) => type === types.REQUEST);
    const renderEmpty = jest.fn(() => null);
    const tree = await mount(
      store,
      <Screen active options={{}} renderEmpty={renderEmpty} />,
    );
    expect(requests()).toHaveLength(1);
    await act(async () =>
      store.dispatch({
        type: types.SUCCESS,
        payload: { items: [], nextUrl: null },
      }),
    );
    expect(requests()).toHaveLength(1);

    actions.length = 0;
    renderEmpty.mockClear();
    await act(async () =>
      tree.root.findByType(RefreshControl).props.onRefresh(),
    );
    expect(requests()).toHaveLength(1);
    expect(tree.root.findByType(RefreshControl).props.refreshing).toBe(true);
    expect(renderEmpty).not.toHaveBeenCalled();

    await act(async () => store.dispatch({ type: types.FAILURE }));
    expect(requests()).toHaveLength(1);
    expect(tree.root.findByType(RefreshControl).props.refreshing).toBe(false);
    act(() => tree.unmount());
  });
});

describe.each([
  ['Illusts', FollowingUserIllusts, actionTypes.FOLLOWING_USER_ILLUSTS],
  ['Novels', FollowingUserNovels, actionTypes.FOLLOWING_USER_NOVELS],
])('visibility filter of FollowingUser%s', (kind, Screen, types) => {
  it('sends one request per filter, also while one is running', async () => {
    const { store, actions } = createTestStore();
    const tree = await mount(store, <Screen options={{ restrict: 'all' }} />);
    const change = (restrict) =>
      act(async () =>
        tree.update(
          <Provider store={store}>
            <Screen options={{ restrict }} />
          </Provider>,
        ),
      );
    await change('private');
    await act(async () =>
      store.dispatch({ type: types.SUCCESS, payload: { items: [] } }),
    );
    await change('public');

    expect(
      actions
        .filter(({ type }) => type === types.REQUEST)
        .map(({ payload }) => payload.options.restrict),
    ).toEqual(['all', 'private', 'public']);
    act(() => tree.unmount());
  });

  it('stays with the list when more is loaded', async () => {
    const { store } = createTestStore();
    const options = { restrict: 'private' };
    const tree = await mount(store, <Screen options={options} />);
    await act(async () =>
      store.dispatch({
        type: types.SUCCESS,
        payload: { items: [], nextUrl: 'page-2' },
      }),
    );
    await act(async () => tree.root.findByType(FlatList).props.onEndReached());
    await act(async () => store.dispatch({ type: types.FAILURE }));

    // The request that is repeated after a connection loss is built from this.
    expect(store.getState()[`followingUser${kind}`]).toMatchObject({
      options,
      nextUrl: 'page-2',
    });
    act(() => tree.unmount());
  });
});
