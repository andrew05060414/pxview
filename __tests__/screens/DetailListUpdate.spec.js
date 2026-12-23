import React, { useState } from 'react';
import { DeviceEventEmitter, FlatList, Platform } from 'react-native';
import ViewPager from 'react-native-pager-view';
import renderer, { act } from 'react-test-renderer';
import { createStore } from 'redux';
import { Provider } from 'react-redux';
import Detail from '../../src/screens/Shared/Detail';
import NovelDetail from '../../src/screens/Shared/NovelDetail';
import IllustDetailContent from '../../src/components/IllustDetailContent';
import NovelDetailContent from '../../src/components/NovelDetailContent';
import BookmarkIllustButton from '../../src/components/BookmarkIllustButton';
import BookmarkNovelButton from '../../src/components/BookmarkNovelButton';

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

const ids = [1, 2, 3, 4, 5];
const user = { id: 9, profile_image_urls: {} };
const makeItem = (id) => ({
  id,
  title: `work ${id}`,
  page_count: 1,
  meta_single_page: {},
  image_urls: {},
  user,
});
const makeItems = (...listed) => listed.map(makeItem);
const entities = Object.fromEntries(
  ids.map((id) => [id, { ...makeItem(id), user: user.id }]),
);
const store = createStore(() => ({
  auth: { user: null },
  muteUsers: { items: [] },
  illustDetail: {},
  novelDetail: {},
  entities: {
    illusts: entities,
    novels: entities,
    users: { [user.id]: user },
  },
}));

describe.each([
  ['Detail', Detail, IllustDetailContent, BookmarkIllustButton],
  ['NovelDetail', NovelDetail, NovelDetailContent, BookmarkNovelButton],
])('%s when the list behind it changes', (_, Screen, Content, Bookmark) => {
  let tree;

  const Route = ({ index }) => {
    const [params, setParams] = useState({
      items: makeItems(...ids),
      index,
      parentListKey: 'list',
    });
    const navigation = {
      setParams: (next) => setParams((prev) => ({ ...prev, ...next })),
    };
    return <Screen route={{ params }} navigation={navigation} />;
  };
  const open = (index, OS) => {
    jest.replaceProperty(Platform, 'OS', OS);
    act(() => {
      tree = renderer.create(
        <Provider store={store}>
          <Route index={index} />
        </Provider>,
        // the screens wait for the ref of their view
        { createNodeMock: () => ({}) },
      );
    });
  };
  const updateList = (...listed) =>
    act(() => {
      DeviceEventEmitter.emit('masterListUpdate', {
        listKey: 'list',
        items: makeItems(...listed),
      });
    });
  // the page the pager starts at, the current page and the button on top of it
  const getShown = () => {
    const pager =
      Platform.OS === 'android'
        ? tree.root.findByType(ViewPager).props.initialPage
        : tree.root.findByType(FlatList).props.initialScrollIndex;
    const [page] = tree.root
      .findAllByType(Content)
      .filter(({ props }) => props.itemIndex === props.currentIndex);
    return [
      pager,
      page?.props.item.id,
      tree.root.findByType(Bookmark).props.item.id,
    ];
  };

  afterEach(() => {
    act(() => tree.unmount());
    jest.restoreAllMocks();
  });

  describe.each(['android', 'ios'])('on %s', (OS) => {
    test.each([
      ['the last work was removed', 4, [1, 2, 3, 4], 3, 4],
      ['only an earlier work is left', 4, [2], 0, 2],
      ['the work and earlier ones were removed', 2, [2, 4, 5], 1, 4],
      ['an earlier work was removed', 2, [2, 3, 4, 5], 1, 3],
    ])('%s', (__, index, listed, shownIndex, shownId) => {
      open(index, OS);
      updateList(...listed);
      expect(getShown()).toEqual([shownIndex, shownId, shownId]);
    });

    test('keeps showing the work when the list is emptied', () => {
      open(4, OS);
      updateList();
      expect(getShown()).toEqual([4, 5, 5]);
    });
  });
});
