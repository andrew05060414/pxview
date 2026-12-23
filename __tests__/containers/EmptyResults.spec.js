import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { FlatList } from 'react-native';
import { Provider } from 'react-redux';
import { createStore } from 'redux';

jest.mock('react-native-paper', () => ({
  useTheme: () => ({ colors: { background: '#000000' } }),
  withTheme: (Component) => Component,
  Divider: 'Divider',
  Text: 'Text',
}));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ push: jest.fn() }),
  useNavigationState: (selector) => selector({ key: 'tabs' }),
  useScrollToTop: () => {},
}));
jest.mock('react-native-offline', () => ({ reducer: (state = {}) => state }));
jest.mock('../../src/common/helpers/i18n', () => ({ getLanguage: () => 'en' }));
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Component) => (props) =>
    <Component {...props} i18n={{}} />,
}));
jest.mock('../../src/components/LoadFailedView', () => 'LoadFailedView');
jest.mock('../../src/components/NoResult', () => 'NoResult');
jest.mock('../../src/components/IllustItem', () => 'IllustItem');
jest.mock('../../src/components/NovelItem', () => 'NovelItem');
jest.mock('../../src/components/PXThumbnailTouchable', () => 'Thumbnail');
jest.mock('../../src/containers/FollowButtonContainer', () => 'FollowButton');

import rootReducer from '../../src/common/reducers';
import * as actionTypes from '../../src/common/constants/actionTypes';
import NoResult from '../../src/components/NoResult';
import SearchIllustsResult from '../../src/containers/SearchIllustsResult';
import SearchNovelsResult from '../../src/containers/SearchNovelsResult';
import SearchUsersResult from '../../src/containers/SearchUsersResult';
import FollowingUserIllusts from '../../src/screens/NewWorks/FollowingUserIllusts';
import FollowingUserNovels from '../../src/screens/NewWorks/FollowingUserNovels';
import RelatedIllusts from '../../src/screens/Shared/RelatedIllusts';

const search = { navigationStateKey: 'search', word: 'word', options: {} };
const followed = { options: {}, renderEmpty: () => <NoResult /> };

it.each([
  [
    'searched works',
    <SearchIllustsResult {...search} />,
    actionTypes.SEARCH_ILLUSTS,
  ],
  [
    'searched novels',
    <SearchNovelsResult {...search} />,
    actionTypes.SEARCH_NOVELS,
  ],
  [
    'searched users',
    <SearchUsersResult {...search} />,
    actionTypes.SEARCH_USERS,
  ],
  [
    'related works',
    <RelatedIllusts illustId={1} listKey="related" />,
    actionTypes.RELATED_ILLUSTS,
  ],
  [
    'works of followed users',
    <FollowingUserIllusts {...followed} />,
    actionTypes.FOLLOWING_USER_ILLUSTS,
  ],
  [
    'novels of followed users',
    <FollowingUserNovels {...followed} />,
    actionTypes.FOLLOWING_USER_NOVELS,
  ],
])('says that there are no %s after the last page', (_name, screen, types) => {
  const store = createStore(rootReducer);
  let tree;
  act(() => {
    tree = renderer.create(<Provider store={store}>{screen}</Provider>);
  });
  const receiveEmptyPage = (nextUrl) =>
    act(() => {
      store.dispatch({
        type: types.SUCCESS,
        payload: {
          navigationStateKey: 'search',
          illustId: 1,
          items: [],
          nextUrl,
        },
      });
    });

  receiveEmptyPage('page-2');
  expect(tree.root.findAllByType(FlatList)).toHaveLength(1);
  expect(tree.root.findAllByType(NoResult)).toHaveLength(0);
  receiveEmptyPage(null);
  expect(tree.root.findAllByType(NoResult)).toHaveLength(1);
  act(() => tree.unmount());
});
