import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Provider } from 'react-redux';
import { applyMiddleware, combineReducers, createStore } from 'redux';
import createSagaMiddleware from 'redux-saga';
import pixiv from '../../src/common/helpers/apiClient';
import BookmarkIllustModal from '../../src/containers/BookmarkIllustModal';
import BookmarkNovelModal from '../../src/containers/BookmarkNovelModal';
import FollowModal from '../../src/containers/FollowModal';
import Loader from '../../src/components/Loader';
import PXTouchable from '../../src/components/PXTouchable';
import { LocalizationContext } from '../../src/components/Localization/LocalizationProvider';
import illustBookmarkDetail from '../../src/common/reducers/illustBookmarkDetail';
import novelBookmarkDetail from '../../src/common/reducers/novelBookmarkDetail';
import userFollowDetail from '../../src/common/reducers/userFollowDetail';
import { watchFetchIllustBookmarkDetail } from '../../src/common/sagas/illustBookmarkDetail';
import { watchFetchNovelBookmarkDetail } from '../../src/common/sagas/novelBookmarkDetail';
import { watchFetchUserFollowDetail } from '../../src/common/sagas/userFollowDetail';
import * as bookmarkIllustActions from '../../src/common/actions/bookmarkIllust';
import * as bookmarkNovelActions from '../../src/common/actions/bookmarkNovel';
import * as followUserActions from '../../src/common/actions/followUser';
import { BOOKMARK_TYPES, FOLLOWING_TYPES } from '../../src/common/constants';
import en from '../../src/common/constants/strings/en.json';

jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../../src/common/helpers/apiClient', () => ({
  illustBookmarkDetail: jest.fn(),
  novelBookmarkDetail: jest.fn(),
  userFollowDetail: jest.fn(),
}));

const findButton = (tree, label) =>
  tree.root
    .findAllByType(PXTouchable)
    .find((button) => button.findAll((n) => n.props.children === label).length);

const press = (tree, label) =>
  act(() => findButton(tree, label).props.onPress());

const LIKE_DIALOGS = [
  {
    name: 'illust like dialog',
    Modal: BookmarkIllustModal,
    getProps: (id, isExisting) => ({ illustId: id, isBookmark: isExisting }),
    api: 'illustBookmarkDetail',
    detailKey: 'bookmark_detail',
    labels: { save: en.save, create: en.likeAdd, remove: en.likeRemove },
    types: BOOKMARK_TYPES,
    save: bookmarkIllustActions.bookmarkIllust,
    remove: bookmarkIllustActions.unbookmarkIllust,
  },
  {
    name: 'novel like dialog',
    Modal: BookmarkNovelModal,
    getProps: (id, isExisting) => ({ novelId: id, isBookmark: isExisting }),
    api: 'novelBookmarkDetail',
    detailKey: 'bookmark_detail',
    labels: { save: en.save, create: en.likeAdd, remove: en.likeRemove },
    types: BOOKMARK_TYPES,
    save: bookmarkNovelActions.bookmarkNovel,
    remove: bookmarkNovelActions.unbookmarkNovel,
  },
];

const followDialog = {
  name: 'follow dialog',
  Modal: FollowModal,
  getProps: (id, isExisting) => ({ userId: id, isFollow: isExisting }),
  api: 'userFollowDetail',
  detailKey: 'follow_detail',
  labels: { save: en.follow, create: en.follow, remove: en.followRemove },
  types: FOLLOWING_TYPES,
  save: (id, type) => followUserActions.followUser(id, type),
  remove: followUserActions.unfollowUser,
};

describe.each([...LIKE_DIALOGS, followDialog])('$name', (dialog) => {
  const { Modal, getProps, api, detailKey, labels, types } = dialog;
  let store;
  let actions;
  let task;
  let tree;
  let requests;

  const createDetail = (restrict, ...tags) => ({
    [detailKey]: {
      restrict,
      tags: tags.map((name) => ({ name, is_registered: true })),
    },
  });

  const open = (id, isExisting) => {
    act(() => {
      tree = renderer.create(
        <Provider store={store}>
          <LocalizationContext.Provider value={{ i18n: en, lang: 'en' }}>
            <Modal {...getProps(id, isExisting)} />
          </LocalizationContext.Provider>
        </Provider>,
      );
    });
  };

  const respond = (index, response) =>
    act(async () => requests[index].resolve(response));
  const fail = (index) =>
    act(async () => requests[index].reject(new Error('offline')));

  beforeEach(() => {
    requests = [];
    pixiv[api].mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          requests.push({ resolve, reject });
        }),
    );
    actions = [];
    const sagaMiddleware = createSagaMiddleware();
    store = createStore(
      combineReducers({
        illustBookmarkDetail,
        novelBookmarkDetail,
        userFollowDetail,
      }),
      applyMiddleware(sagaMiddleware, () => (next) => (action) => {
        actions.push(action);
        return next(action);
      }),
    );
    task = sagaMiddleware.run(function* watchDetails() {
      yield* watchFetchIllustBookmarkDetail();
      yield* watchFetchNovelBookmarkDetail();
      yield* watchFetchUserFollowDetail();
    });
  });

  afterEach(() => {
    act(() => tree.unmount());
    task.cancel();
  });

  test('cannot save before the current state is known', async () => {
    open(1, true);
    expect(tree.root.findAllByType(Loader)).toHaveLength(1);
    expect(findButton(tree, labels.save)).toBeUndefined();
    expect(findButton(tree, en.retry)).toBeUndefined();

    await respond(0, createDetail('private', 'cat'));
    expect(tree.root.findAllByType(Loader)).toHaveLength(0);
    press(tree, labels.save);
    expect(actions).toContainEqual(dialog.save(1, types.PRIVATE, ['cat']));
  });

  test('offers a retry instead of saving when the request failed', async () => {
    open(1, true);
    await fail(0);
    expect(tree.root.findAllByType(Loader)).toHaveLength(0);
    expect(findButton(tree, labels.save)).toBeUndefined();

    press(tree, en.retry);
    expect(requests).toHaveLength(2);
    expect(tree.root.findAllByType(Loader)).toHaveLength(1);

    await respond(1, createDetail('private', 'cat'));
    expect(findButton(tree, en.retry)).toBeUndefined();
    press(tree, labels.save);
    expect(actions).toContainEqual(dialog.save(1, types.PRIVATE, ['cat']));
  });

  test('can still remove it when the request failed', async () => {
    open(1, true);
    await fail(0);
    press(tree, labels.remove);
    expect(actions).toContainEqual(dialog.remove(1));
  });

  test('can still create it when the request failed', async () => {
    open(1, false);
    await fail(0);
    expect(findButton(tree, en.retry)).toBeDefined();
    press(tree, labels.create);
    expect(actions).toContainEqual(dialog.save(1, types.PUBLIC, []));
  });

  test('does not use the state of the dialog that was open before', async () => {
    open(1, true);
    await respond(0, createDetail('private', 'cat'));
    act(() => tree.unmount());

    open(2, false);
    // A new like does not have to wait, the follow dialog is empty until then.
    if (dialog === followDialog) {
      await fail(1);
    }
    press(tree, labels.create);
    expect(actions).toContainEqual(dialog.save(2, types.PUBLIC, []));
  });

  test('ignores a late detail of the dialog that was open before', async () => {
    open(1, true);
    act(() => tree.unmount());
    open(2, true);

    await respond(0, createDetail('public', 'dog'));
    expect(findButton(tree, labels.save)).toBeUndefined();

    await respond(1, createDetail('private', 'cat'));
    press(tree, labels.save);
    expect(actions).toContainEqual(dialog.save(2, types.PRIVATE, ['cat']));
  });
});
