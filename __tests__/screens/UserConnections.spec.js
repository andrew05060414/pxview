import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { FlatList, ScrollView } from 'react-native';
import { Provider } from 'react-redux';
import { applyMiddleware, createStore } from 'redux';

jest.mock('react-native-paper', () => ({
  useTheme: () => ({ colors: { background: '#000000' } }),
  withTheme: (Component) => Component,
  Button: 'Button',
  Text: 'Text',
}));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ push: jest.fn() }),
}));
jest.mock('react-native-offline', () => ({ reducer: (state = {}) => state }));
jest.mock('../../src/common/helpers/i18n', () => ({ getLanguage: () => 'en' }));
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Component) => Component,
}));
jest.mock('../../src/components/EmptyStateView', () => 'EmptyStateView');
jest.mock('../../src/components/IllustItem', () => 'IllustItem');
jest.mock('../../src/components/NovelItem', () => 'NovelItem');
jest.mock('../../src/components/PXTouchable', () => 'PXTouchable');
jest.mock(
  '../../src/components/PXThumbnailTouchable',
  () => 'PXThumbnailTouchable',
);
jest.mock(
  '../../src/containers/FollowButtonContainer',
  () => 'FollowButtonContainer',
);

import rootReducer from '../../src/common/reducers';
import { addMuteUser } from '../../src/common/actions/muteUsers';
import * as actionTypes from '../../src/common/constants/actionTypes';
import EmptyStateView from '../../src/components/EmptyStateView';
import UserFollowers from '../../src/screens/MyPage/MyConnection/UserFollowers';
import UserFollowing from '../../src/screens/MyPage/MyConnection/UserFollowing';
import UserMyPixiv from '../../src/screens/MyPage/MyConnection/UserMyPixiv';

const followingType = 'PUBLIC';

const createTestStore = () => {
  const actions = [];
  const store = createStore(
    rootReducer,
    applyMiddleware(() => (next) => (action) => {
      actions.push(action);
      return next(action);
    }),
  );
  return { store, actions };
};

const entitiesOf = (ids) => ({
  users: Object.fromEntries(
    ids.map((id) => [id, { id, name: `${id}`, profile_image_urls: {} }]),
  ),
  userPreviews: Object.fromEntries(ids.map((id) => [id, { id, user: id }])),
});

describe.each([
  ['UserFollowing', UserFollowing, actionTypes.USER_FOLLOWING, 1],
  ['UserFollowers', UserFollowers, actionTypes.USER_FOLLOWERS, 1],
  ['UserMyPixiv', UserMyPixiv, actionTypes.USER_MY_PIXIV, 0],
])('%s', (_name, Screen, types, emptyViews) => {
  const screenOf = (userId) => (
    <Screen
      userId={userId}
      followingType={followingType}
      i18n={{}}
      navigation={{ push: jest.fn() }}
    />
  );
  const succeed = (store, userId, items, nextUrl = null) =>
    act(() => {
      store.dispatch({
        type: types.SUCCESS,
        payload: {
          userId,
          followingType,
          items,
          nextUrl,
          entities: entitiesOf(items),
        },
      });
    });
  const mount = (element) => {
    let tree;
    act(() => {
      tree = renderer.create(element);
    });
    return tree;
  };
  const shownIds = (tree) =>
    tree.root.findByType(FlatList).props.data.map(({ user }) => user.id);

  it('keeps the list of a user when the list of another user is opened', () => {
    const { store } = createTestStore();
    const first = mount(<Provider store={store}>{screenOf(1)}</Provider>);
    succeed(store, 1, [11, 12]);

    const second = mount(<Provider store={store}>{screenOf(2)}</Provider>);
    expect(shownIds(first)).toEqual([11, 12]);
    succeed(store, 2, [21]);
    act(() => {
      store.dispatch({
        type: types.FAILURE,
        payload: { userId: 2, followingType },
      });
    });

    expect(shownIds(second)).toEqual([21]);
    expect(shownIds(first)).toEqual([11, 12]);
    act(() => first.unmount());
    act(() => second.unmount());
  });

  it('loads each page once and lists a user once', () => {
    const { store, actions } = createTestStore();
    const tree = mount(<Provider store={store}>{screenOf(1)}</Provider>);
    succeed(store, 1, [11, 12], 'page-2');
    actions.length = 0;

    act(() => tree.root.findByType(FlatList).props.onEndReached());
    act(() => tree.root.findByType(FlatList).props.onEndReached());
    expect(
      actions
        .filter(({ type }) => type === types.REQUEST)
        .map(({ payload }) => payload.nextUrl),
    ).toEqual(['page-2']);

    // The pages shift when somebody is followed between two requests.
    succeed(store, 1, [12, 13]);
    expect(shownIds(tree)).toEqual([11, 12, 13]);
    act(() => tree.unmount());
  });

  it('goes on if all users of a page are muted', () => {
    const { store, actions } = createTestStore();
    const requestedPages = () =>
      actions
        .filter(({ type }) => type === types.REQUEST)
        .map(({ payload }) => payload.nextUrl);
    store.dispatch({
      type: actionTypes.MUTE_SETTINGS.SET,
      payload: { isHideMute: true },
    });
    [11, 12, 13].forEach((id) => store.dispatch(addMuteUser({ id })));
    const tree = mount(<Provider store={store}>{screenOf(1)}</Provider>);
    actions.length = 0;

    succeed(store, 1, [11, 12], 'page-2');
    expect(tree.root.findAllByType(EmptyStateView)).toHaveLength(0);
    const { props } = tree.root.findByType(ScrollView);
    expect(props.refreshControl.props.onRefresh).toEqual(expect.any(Function));
    act(() => {
      props.onLayout({ nativeEvent: { layout: { height: 600 } } });
      props.onContentSizeChange(390, 0);
    });
    expect(requestedPages()).toEqual(['page-2']);

    succeed(store, 1, [13], 'page-3');
    expect(requestedPages()).toEqual(['page-2', 'page-3']);
    succeed(store, 1, [14], null);
    expect(shownIds(tree)).toEqual([14]);

    act(() => store.dispatch(addMuteUser({ id: 14 })));
    expect(tree.root.findAllByType(EmptyStateView)).toHaveLength(emptyViews);
    act(() => tree.unmount());
  });
});
