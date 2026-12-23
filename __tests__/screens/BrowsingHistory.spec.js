import React, { useEffect, useState } from 'react';
import { FlatList, Platform } from 'react-native';
import ViewPager from 'react-native-pager-view';
import renderer, { act } from 'react-test-renderer';
import { createStore } from 'redux';
import { Provider } from 'react-redux';
import rootReducer from '../../src/common/reducers';
import { addBrowsingHistoryIllusts } from '../../src/common/actions/browsingHistoryIllusts';
import { addBrowsingHistoryNovels } from '../../src/common/actions/browsingHistoryNovels';
import BrowsingHistoryIllusts from '../../src/screens/MyPage/BrowsingHistory/BrowsingHistoryIllusts';
import BrowsingHistoryNovels from '../../src/screens/MyPage/BrowsingHistory/BrowsingHistoryNovels';
import Detail from '../../src/screens/Shared/Detail';
import NovelDetail from '../../src/screens/Shared/NovelDetail';
import IllustItem from '../../src/components/IllustItem';
import NovelItem from '../../src/components/NovelItem';

const mockPush = jest.fn();
// the pages that were built and removed, by the id of their work
const mockMounted = jest.fn();
const mockUnmounted = jest.fn();
const MockPage = ({ item }) => {
  useEffect(() => {
    mockMounted(item.id);
    return () => mockUnmounted(item.id);
  }, [item.id]);
  return null;
};

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ push: mockPush }),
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
jest.mock('../../src/components/IllustItem', () => () => null);
jest.mock('../../src/components/NovelItem', () => () => null);
jest.mock('../../src/components/IllustDetailContent', () => (props) => (
  <MockPage {...props} />
));
jest.mock('../../src/components/NovelDetailContent', () => (props) => (
  <MockPage {...props} />
));
jest.mock('../../src/components/BookmarkIllustButton', () => () => null);
jest.mock('../../src/components/BookmarkNovelButton', () => () => null);
jest.mock('../../src/components/DetailInfoModal', () => () => null);
jest.mock('../../src/components/PXBottomSheet', () => () => null);
jest.mock('../../src/components/PXHeader', () => () => null);

const makeWork = (id) => ({
  id,
  title: `work ${id}`,
  page_count: 1,
  meta_single_page: {},
  image_urls: {},
  user: 9,
});
const works = Object.fromEntries([1, 2, 3, 50].map((id) => [id, makeWork(id)]));

describe.each(['android', 'ios'])('the browsing history on %s', (OS) => {
  let tree;

  afterEach(() => {
    act(() => tree.unmount());
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  test.each([
    [
      'illust',
      BrowsingHistoryIllusts,
      IllustItem,
      Detail,
      addBrowsingHistoryIllusts,
    ],
    ['novel', BrowsingHistoryNovels, NovelItem, NovelDetail, addBrowsingHistoryNovels],
  ])(
    'an open %s stays as it is when another work is viewed on top of it',
    (_, History, Item, Screen, addToHistory) => {
      jest.replaceProperty(Platform, 'OS', OS);
      const store = createStore(rootReducer);
      store.dispatch({
        type: 'TEST',
        payload: {
          entities: {
            illusts: works,
            novels: works,
            users: { 9: { id: 9, name: 'U', profile_image_urls: {} } },
          },
        },
      });
      [3, 2, 1].forEach((id) => store.dispatch(addToHistory(id)));

      const DetailRoute = () => {
        const [params, setParams] = useState(mockPush.mock.lastCall[1]);
        const navigation = {
          setParams: (next) => setParams((prev) => ({ ...prev, ...next })),
        };
        return <Screen route={{ params }} navigation={navigation} />;
      };
      const element = (isDetailOpen) => (
        <Provider store={store}>
          <History route={{ key: 'BrowsingHistory-1' }} />
          {isDetailOpen && <DetailRoute />}
        </Provider>
      );
      act(() => {
        // the screens wait for the ref of their view
        tree = renderer.create(element(false), { createNodeMock: () => ({}) });
      });
      act(() => tree.root.findAllByType(Item)[1].props.onPressItem());
      act(() => tree.update(element(true)));
      expect(mockMounted).toHaveBeenCalledWith(2);

      act(() => store.dispatch(addToHistory(50)));
      expect(tree.root.findAllByType(Item)).toHaveLength(4);
      expect(mockUnmounted).not.toHaveBeenCalled();
      const pager = tree.root.findByType(Screen);
      expect(
        OS === 'android'
          ? pager.findByType(ViewPager).props.initialPage
          : pager.findByType(FlatList).props.initialScrollIndex,
      ).toBe(1);
    },
  );
});
