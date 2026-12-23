import React from 'react';
import { DeviceEventEmitter } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import MyWorks from '../../src/screens/MyPage/MyWorks';
import rootReducer from '../../src/common/reducers';
import { fetchUserIllustsSuccess } from '../../src/common/actions/userIllusts';
import { fetchUserMangasSuccess } from '../../src/common/actions/userMangas';
import { fetchUserNovelsSuccess } from '../../src/common/actions/userNovels';
import {
  USER_ILLUSTS,
  USER_MANGAS,
  USER_NOVELS,
} from '../../src/common/constants/actionTypes';

const mockPush = jest.fn();

jest.mock('react-native-offline', () => ({ reducer: (state = {}) => state }));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ push: mockPush }),
}));
jest.mock('../../src/common/helpers/i18n', () => ({ getLanguage: () => 'en' }));
jest.mock('../../src/components/PXTabView', () => {
  const ReactLib = require('react');
  // every tab was visited
  return ({ navigationState, renderScene }) =>
    navigationState.routes.map((route) =>
      ReactLib.createElement(
        ReactLib.Fragment,
        { key: route.key },
        renderScene({ route }),
      ),
    );
});
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Component) => (props) => {
    const ReactLib = require('react');
    return ReactLib.createElement(Component, { ...props, i18n: {} });
  },
}));
jest.mock('../../src/components/IllustItem', () => 'IllustItem');
jest.mock('../../src/components/NovelItem', () => 'NovelItem');
jest.mock('../../src/components/Loader', () => 'Loader');

const USER_ID = 7;
const users = { [USER_ID]: { id: USER_ID, name: 'U' } };
const work = (id) => ({ id, user: USER_ID, tags: [] });

const illusts = (...ids) => [
  { users, illusts: Object.fromEntries(ids.map((id) => [id, work(id)])) },
  ids,
  USER_ID,
  'https://app-api.pixiv.net/v1/user/illusts?offset=30',
];
const novels = (...ids) => [
  { users, novels: Object.fromEntries(ids.map((id) => [id, work(id)])) },
  ids,
  USER_ID,
  'https://app-api.pixiv.net/v1/user/novels?offset=30',
];

describe('MyWorks', () => {
  it.each([
    ['IllustItem', 1, 'onDetailListEndReached', USER_ILLUSTS.REQUEST],
    ['IllustItem', 11, 'onDetailListEndReached', USER_MANGAS.REQUEST],
    ['NovelItem', 21, 'onNovelDetailListEndReached', USER_NOVELS.REQUEST],
  ])(
    'extends the pages opened from %s %i only with works of its own tab',
    (itemType, id, endReachedEvent, request) => {
      const requests = [];
      const store = createStore((state, action) => {
        if (action.type.endsWith('REQUEST')) {
          requests.push(action.type);
        }
        return rootReducer(state, action);
      });
      store.dispatch(fetchUserIllustsSuccess(...illusts(1, 2)));
      store.dispatch(fetchUserMangasSuccess(...illusts(11, 12)));
      store.dispatch(fetchUserNovelsSuccess(...novels(21, 22)));
      let tree;
      act(() => {
        tree = renderer.create(
          <Provider store={store}>
            <MyWorks
              navigation={{}}
              route={{ key: 'MyWorks-1', params: { userId: USER_ID } }}
            />
          </Provider>,
        );
      });

      const [item] = tree.root
        .findAllByType(itemType)
        .filter(({ props }) => (props.illustId ?? props.novelId) === id);
      mockPush.mockClear();
      act(() => {
        item.props.onPressItem();
      });
      const { parentListKey } = mockPush.mock.calls[0][1];

      act(() => {
        DeviceEventEmitter.emit(endReachedEvent, { parentListKey });
      });
      expect(requests).toEqual([request]);

      const updates = [];
      const subscription = DeviceEventEmitter.addListener(
        'masterListUpdate',
        ({ listKey, items }) => {
          if (listKey === parentListKey) {
            updates.push(items.map((updated) => updated.id));
          }
        },
      );
      act(() => {
        store.dispatch(fetchUserIllustsSuccess(...illusts(3)));
        store.dispatch(fetchUserMangasSuccess(...illusts(13)));
        store.dispatch(fetchUserNovelsSuccess(...novels(23)));
      });
      subscription.remove();
      act(() => {
        tree.unmount();
      });

      expect(updates).toEqual([[id, id + 1, id + 2]]);
    },
  );
});
