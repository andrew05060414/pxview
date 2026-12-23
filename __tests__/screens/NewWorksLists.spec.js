import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { FlatList } from 'react-native';
import { Provider } from 'react-redux';
import { applyMiddleware, createStore } from 'redux';
import createSagaMiddleware from 'redux-saga';

jest.mock('react-native-paper', () => ({
  useTheme: () => ({ colors: { background: '#000000' } }),
  withTheme: (Component) => Component,
}));
jest.mock('@react-navigation/native', () => {
  const state = { key: 'tabs' };
  return {
    useNavigation: () => ({ push: jest.fn() }),
    useNavigationState: (selector) => selector(state),
    useScrollToTop: () => {},
  };
});
jest.mock('react-native-offline', () => ({ reducer: (state = {}) => state }));
jest.mock('../../src/common/helpers/i18n', () => ({ getLanguage: () => 'en' }));
jest.mock('../../src/components/IllustItem', () => 'IllustItem');
jest.mock('../../src/common/helpers/apiClient', () => ({
  __esModule: true,
  default: { illustNew: jest.fn(), requestUrl: jest.fn() },
}));

import rootReducer from '../../src/common/reducers';
import pixiv from '../../src/common/helpers/apiClient';
import { NEW_ILLUSTS } from '../../src/common/constants/actionTypes';
import { watchFetchNewIllusts } from '../../src/common/sagas/newIllusts';
import NewIllusts from '../../src/screens/NewWorks/NewIllusts';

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
    await act(async () => list.props.onEndReached());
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
