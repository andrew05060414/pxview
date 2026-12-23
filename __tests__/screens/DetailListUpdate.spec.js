import React, { useState } from 'react';
import { FlatList, Platform } from 'react-native';
import ViewPager from 'react-native-pager-view';
import renderer, { act } from 'react-test-renderer';
import { createStore } from 'redux';
import { Provider } from 'react-redux';
import rootReducer from '../../src/common/reducers';
import { restoreSettings as setMuteTags } from '../../src/common/actions/muteTags';
import { addMuteUser } from '../../src/common/actions/muteUsers';
import { setSettings } from '../../src/common/actions/muteSettings';
import {
  clearUserIllusts,
  fetchUserIllustsSuccess,
} from '../../src/common/actions/userIllusts';
import {
  clearUserNovels,
  fetchUserNovelsSuccess,
} from '../../src/common/actions/userNovels';
import Detail from '../../src/screens/Shared/Detail';
import NovelDetail from '../../src/screens/Shared/NovelDetail';
import UserIllusts from '../../src/screens/Shared/UserIllusts';
import UserNovels from '../../src/screens/Shared/UserNovels';
import IllustDetailContent from '../../src/components/IllustDetailContent';
import NovelDetailContent from '../../src/components/NovelDetailContent';
import BookmarkIllustButton from '../../src/components/BookmarkIllustButton';
import BookmarkNovelButton from '../../src/components/BookmarkNovelButton';

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({}),
}));
jest.mock('react-native-offline', () => ({ reducer: (state = {}) => state }));
jest.mock('../../src/common/helpers/i18n', () => ({ getLanguage: () => 'en' }));
jest.mock('react-native-share', () => ({ open: jest.fn() }));
jest.mock('react-navigation-backhandler', () => ({
  AndroidBackHandler: ({ children }) => children,
}));
jest.mock('../../src/components/HOC/enhanceSaveImage', () => (Comp) => (props) => (
  <Comp {...props} i18n={{}} />
));
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Comp) => (props) => <Comp {...props} i18n={{}} />,
}));
jest.mock('../../src/common/helpers/firebase', () => ({ logEvent: jest.fn() }));
jest.mock('../../src/components/IllustDetailContent', () => () => null);
jest.mock('../../src/components/NovelDetailContent', () => () => null);
jest.mock('../../src/components/BookmarkIllustButton', () => () => null);
jest.mock('../../src/components/BookmarkNovelButton', () => () => null);
jest.mock('../../src/components/DetailInfoModal', () => () => null);
jest.mock('../../src/components/PXBottomSheet', () => () => null);
jest.mock('../../src/components/PXHeader', () => () => null);
jest.mock('../../src/components/IllustItem', () => () => null);
jest.mock('../../src/components/NovelItem', () => () => null);

const ids = [1, 2, 3, 4, 5];
const makeUser = (id) => ({ id, name: 'U', profile_image_urls: {} });
// the works 4 and up were made by the user 20
const works = Object.fromEntries(
  [...ids, 6].map((id) => [
    id,
    {
      id,
      title: `work ${id}`,
      page_count: 1,
      meta_single_page: {},
      image_urls: {},
      tags: [{ name: `tag ${id}` }],
      user: id > 3 ? 20 : 10,
    },
  ]),
);
const entities = {
  illusts: works,
  novels: works,
  users: { 10: makeUser(10), 20: makeUser(20) },
};

describe.each([
  [
    'Detail',
    Detail,
    UserIllusts,
    clearUserIllusts,
    fetchUserIllustsSuccess,
    IllustDetailContent,
    BookmarkIllustButton,
  ],
  [
    'NovelDetail',
    NovelDetail,
    UserNovels,
    clearUserNovels,
    fetchUserNovelsSuccess,
    NovelDetailContent,
    BookmarkNovelButton,
  ],
])('%s when the list behind it changes', (...args) => {
  const [, Screen, List, clear, addPage, Content, Bookmark] = args;
  let store;
  let tree;

  const Route = ({ index }) => {
    const [params, setParams] = useState({
      items: ids.map((id) => ({
        ...works[id],
        user: entities.users[works[id].user],
      })),
      index,
      parentListKey:
        List === UserIllusts ? 'list-userIllusts' : 'list-userNovels',
    });
    const navigation = {
      setParams: (next) => setParams((prev) => ({ ...prev, ...next })),
    };
    return <Screen route={{ params }} navigation={navigation} />;
  };
  const dispatch = (...actions) =>
    act(() => actions.forEach((action) => store.dispatch(action)));
  const open = (index, OS) => {
    jest.replaceProperty(Platform, 'OS', OS);
    store = createStore(rootReducer);
    dispatch(setSettings({ isHideMute: true }), addPage(entities, ids, 1));
    act(() => {
      tree = renderer.create(
        <Provider store={store}>
          <List userId={1} route={{ key: 'list' }} />
          <Route index={index} />
        </Provider>,
        // the screens wait for the ref of their view
        { createNodeMock: () => ({}) },
      );
    });
  };
  const muteTagsOf = (...muted) =>
    setMuteTags({ items: muted.map((id) => `tag ${id}`) });
  // the page the pager starts at, the current page and the button on top of it
  const getShown = () => {
    const screen = tree.root.findByType(Screen);
    const pager =
      Platform.OS === 'android'
        ? screen.findByType(ViewPager).props.initialPage
        : screen.findByType(FlatList).props.initialScrollIndex;
    const [page] = screen
      .findAllByType(Content)
      .filter(({ props }) => props.itemIndex === props.currentIndex);
    return [
      pager,
      page?.props.item.id,
      screen.findByType(Bookmark).props.item.id,
    ];
  };

  afterEach(() => {
    act(() => tree.unmount());
    jest.restoreAllMocks();
  });

  describe.each(['android', 'ios'])('on %s', (OS) => {
    test.each([
      ['the last work was removed', 4, [5], 3, 4],
      ['only an earlier work is left', 4, [1, 3, 4, 5], 0, 2],
      ['the work and earlier ones were removed', 2, [1, 3], 1, 4],
      ['an earlier work was removed', 2, [1], 1, 3],
      ['keeps showing the work when the list is emptied', 4, ids, 4, 5],
    ])('mute: %s', (__, index, muted, shownIndex, shownId) => {
      open(index, OS);
      dispatch(muteTagsOf(...muted));
      expect(getShown()).toEqual([shownIndex, shownId, shownId]);
    });

    test('mute: the works of the author were removed', () => {
      open(3, OS);
      dispatch(addMuteUser(makeUser(20)));
      expect(getShown()).toEqual([2, 3, 3]);
    });

    test('mute: a muted work stays until muted works are hidden', () => {
      open(3, OS);
      dispatch(setSettings({ isHideMute: false }));
      dispatch(addMuteUser(makeUser(20)));
      expect(getShown()).toEqual([3, 4, 4]);
      dispatch(setSettings({ isHideMute: true }));
      expect(getShown()).toEqual([2, 3, 3]);
    });

    test('reload: keeps showing a work that is not on the first page', () => {
      open(3, OS);
      dispatch(clear(1));
      dispatch(addPage(entities, [6, 1], 1));
      expect(getShown()).toEqual([3, 4, 4]);
      dispatch(addPage(entities, [2, 3], 1));
      expect(getShown()).toEqual([3, 4, 4]);
      dispatch(addPage(entities, [4, 5], 1));
      expect(getShown()).toEqual([4, 4, 4]);
      // and follows the list again
      dispatch(muteTagsOf(4));
      expect(getShown()).toEqual([4, 5, 5]);
    });

    test('reload: finds the work after new ones in front', () => {
      open(1, OS);
      dispatch(clear(1));
      dispatch(addPage(entities, [6, 1, 2], 1));
      expect(getShown()).toEqual([2, 2, 2]);
    });

    test('reload: works of a muted author that are not hidden', () => {
      open(4, OS);
      dispatch(setSettings({ isHideMute: false }));
      dispatch(addMuteUser(makeUser(20)));
      dispatch(clear(1));
      dispatch(addPage(entities, [1, 2, 3], 1));
      expect(getShown()).toEqual([4, 5, 5]);
    });
  });
});
