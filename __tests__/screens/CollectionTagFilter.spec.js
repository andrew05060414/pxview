import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Provider } from 'react-redux';
import { applyMiddleware, combineReducers, createStore } from 'redux';
import createSagaMiddleware from 'redux-saga';
import { all } from 'redux-saga/effects';
import pixiv from '../../src/common/helpers/apiClient';
import UserBookmarkIllusts from '../../src/screens/Shared/UserBookmarkIllusts';
import UserBookmarkNovels from '../../src/screens/Shared/UserBookmarkNovels';
import entities from '../../src/common/reducers/entities';
import userBookmarkIllusts from '../../src/common/reducers/userBookmarkIllusts';
import userBookmarkNovels from '../../src/common/reducers/userBookmarkNovels';
import { watchFetchUserBookmarkIllusts } from '../../src/common/sagas/userBookmarkIllusts';
import { watchFetchUserBookmarkNovels } from '../../src/common/sagas/userBookmarkNovels';

jest.mock('../../src/common/helpers/apiClient', () => ({
  userBookmarksIllust: jest.fn(),
  userBookmarksNovel: jest.fn(),
  requestUrl: jest.fn(),
}));
jest.mock('../../src/components/IllustList', () => 'List');
jest.mock('../../src/components/NovelList', () => 'List');

const createWorks = (ids) =>
  ids.map((id) => ({ id, visible: true, tags: [], user: { id: 9 } }));

describe.each([
  ['illusts', UserBookmarkIllusts, 'userBookmarksIllust'],
  ['novels', UserBookmarkNovels, 'userBookmarksNovel'],
])('collection of %s filtered by a tag', (key, Collection, api) => {
  let store;
  let user;
  let task;
  let tree;

  beforeEach(() => {
    user = { id: 9 };
    pixiv[api].mockImplementation(async (userId, { tag }) =>
      tag
        ? { [key]: createWorks([1]), next_url: 'filtered-page-2' }
        : { [key]: createWorks([1, 2]), next_url: 'page-2' },
    );
    pixiv.requestUrl.mockImplementation(async (url) => ({
      [key]: createWorks(url === 'page-2' ? [3] : [4]),
      next_url: null,
    }));
    const sagaMiddleware = createSagaMiddleware();
    store = createStore(
      combineReducers({
        auth: () => ({ user }),
        entities,
        userBookmarkIllusts,
        userBookmarkNovels,
        muteSettings: () => ({ isHideMute: false }),
        muteTags: () => ({ items: [] }),
        muteUsers: () => ({ items: [] }),
      }),
      applyMiddleware(sagaMiddleware),
    );
    task = sagaMiddleware.run(function* watchCollections() {
      yield all([
        watchFetchUserBookmarkIllusts(),
        watchFetchUserBookmarkNovels(),
      ]);
    });
  });

  afterEach(() => {
    act(() => tree.unmount());
    task.cancel();
    jest.clearAllMocks();
  });

  const open = (props) =>
    act(async () => {
      tree = renderer.create(
        <Provider store={store}>
          <Collection userId={9} route={{ key: 'route' }} {...props} />
        </Provider>,
      );
    });

  const getList = () => tree.root.findByType('List').props;
  const getIds = () => getList().data.items.map((item) => item.id);

  test('asks for nothing when a logout closes it', async () => {
    await open({ reload: true, tag: 'cat' });
    expect(pixiv[api]).toHaveBeenCalledTimes(1);
    user = null;
    store.dispatch({ type: 'any' });
    await act(async () => tree.unmount());
    expect(pixiv[api]).toHaveBeenCalledTimes(1);
  });

  test('does not replace the full list of the profile', async () => {
    await open({ reload: true, tag: 'cat' });
    expect(getIds()).toEqual([1]);
    await act(async () => tree.unmount());

    // "View all" on the profile uses the loaded list
    await open();
    expect(getIds()).toEqual([1, 2]);
    await act(async () => getList().loadMoreItems());
    expect(getIds()).toEqual([1, 2, 3]);
  });

  test('is not loaded again when no tag was selected', async () => {
    await open({ reload: true, tag: '' });
    await act(async () => tree.unmount());
    expect(pixiv[api]).toHaveBeenCalledTimes(1);
  });
});
