import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { FlatList, ScrollView, StyleSheet } from 'react-native';

jest.mock('react-native-paper', () => ({
  useTheme: () => ({ colors: { background: '#000000' } }),
  withTheme: (Component) => Component,
  Divider: 'Divider',
  Text: 'Text',
}));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ push: jest.fn() }),
}));

jest.mock('color', () => jest.fn());
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Component) => Component,
}));
jest.mock(
  '../../src/components/PXThumbnailTouchable',
  () => 'PXThumbnailTouchable',
);
jest.mock('../../src/components/PXThumbnail', () => 'PXThumbnail');
jest.mock('../../src/components/LoadFailedView', () => 'LoadFailedView');
jest.mock('../../src/components/IllustItem', () => 'IllustItem');
jest.mock('../../src/components/NovelItem', () => 'NovelItem');
jest.mock(
  '../../src/containers/FollowButtonContainer',
  () => 'FollowButtonContainer',
);

import CommentList from '../../src/components/CommentList';
import Loader from '../../src/components/Loader';
import IllustListContainer, {
  IllustList,
} from '../../src/components/IllustList';
import NovelListContainer, { NovelList } from '../../src/components/NovelList';
import SimpleUserList from '../../src/components/SimpleUserList';
import UserList from '../../src/components/UserList';

const failedListData = {
  items: [],
  loading: false,
  loaded: false,
  refreshing: false,
  error: true,
};

const listProps = {
  navigation: { push: jest.fn() },
  theme: { colors: { background: '#000000' } },
};

describe('failed list recovery', () => {
  it('keeps illustration lists pull-to-refreshable after a failed load', () => {
    const onRefresh = jest.fn();
    let tree;
    act(() => {
      tree = renderer.create(
        <IllustList
          {...listProps}
          data={failedListData}
          onRefresh={onRefresh}
        />,
      );
    });

    const list = tree.root.findByType(FlatList);
    expect(list.props.data).toEqual([]);
    expect(list.props.refreshControl.props.onRefresh).toBe(onRefresh);
  });

  it('keeps novel lists pull-to-refreshable after a failed load', () => {
    const onRefresh = jest.fn();
    let tree;
    act(() => {
      tree = renderer.create(
        <NovelList {...listProps} data={failedListData} onRefresh={onRefresh} />,
      );
    });

    const list = tree.root.findByType(FlatList);
    expect(list.props.data).toEqual([]);
    expect(list.props.refreshControl.props.onRefresh).toBe(onRefresh);
  });
});

describe('failed user list recovery', () => {
  it.each([
    ['with previews', UserList, 'userList'],
    ['without previews', SimpleUserList, 'data'],
  ])(
    'keeps user lists %s pull-to-refreshable after a failed load',
    (_name, List, dataProp) => {
      const onRefresh = jest.fn();
      const render = (change) => (
        <List
          {...{ [dataProp]: { ...failedListData, ...change } }}
          onRefresh={onRefresh}
        />
      );
      let tree;
      act(() => {
        tree = renderer.create(render());
      });

      const list = tree.root.findByType(FlatList);
      expect(list.props.data).toEqual([]);
      expect(list.props.refreshControl.props.onRefresh).toBe(onRefresh);

      // The first load still shows only the loader.
      act(() => tree.update(render({ loading: true, error: false })));
      expect(tree.root.findAllByType(FlatList)).toHaveLength(0);
      act(() => tree.unmount());
    },
  );
});

describe('footer of a user list', () => {
  it.each([
    ['with previews', UserList, 'userList'],
    ['without previews', SimpleUserList, 'data'],
  ])('%s shows the loader only during a request', (_name, List, dataProp) => {
    const loadersOf = (change) => {
      const data = {
        ...failedListData,
        items: [{ id: 1, user: { id: 1, profile_image_urls: {} } }],
        loaded: true,
        error: false,
        nextUrl: 'page-2',
        ...change,
      };
      let tree;
      act(() => {
        tree = renderer.create(<List {...{ [dataProp]: data }} />);
      });
      const loaders = tree.root.findAllByType(Loader);
      const styles = loaders.map(({ props }) => StyleSheet.flatten(props.style));
      act(() => tree.unmount());
      return styles;
    };

    expect(loadersOf()).toEqual([]);
    expect(loadersOf({ loading: true })).toEqual([undefined]);
    // The list keeps its height after a failed page.
    expect(loadersOf({ error: true })).toEqual([{ opacity: 0 }]);
  });
});

describe('refreshing a novel list', () => {
  const refreshing = { ...failedListData, loading: true, refreshing: true };

  it('shows the refresh indicator, or the loader in a nested preview', () => {
    let tree;
    act(() => {
      tree = renderer.create(<NovelList {...listProps} data={refreshing} />);
    });
    expect(tree.root.findAllByType(FlatList)).toHaveLength(1);

    act(() =>
      tree.update(<NovelList {...listProps} data={refreshing} maxItems={10} />),
    );
    expect(tree.root.findAllByType(FlatList)).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'loader-dot' })).not.toHaveLength(
      0,
    );
    act(() => tree.unmount());
  });
});

describe('refreshing a list whose pages do not fill the screen', () => {
  const VIEWPORT = 600;
  const ROW = 100;

  it.each([
    ['illustrations', IllustListContainer, 'data'],
    ['novels', NovelListContainer, 'data'],
    ['users with previews', UserList, 'userList'],
    ['users without previews', SimpleUserList, 'data'],
  ])('loads the second page of %s again', (_name, List, dataProp) => {
    const ref = React.createRef();
    let tree;
    let list = null;
    let height;
    let data = { ...failedListData, error: false, nextUrl: null };
    let requests = [];
    const loadMoreItems = () => {
      if (!data.loading && data.nextUrl) requests.push(data.nextUrl);
    };
    // Reports the layout like the native side, which stays silent as long as
    // the height of the content is the same.
    const layOut = () => {
      const { data: rows, contentContainerStyle } = list.props;
      const { flexGrow } = StyleSheet.flatten(contentContainerStyle) || {};
      const newHeight = Math.max(flexGrow ? VIEWPORT : 0, rows.length * ROW);
      const { props } = tree.root.findByType(ScrollView);
      act(() => {
        if (height === undefined) {
          props.onLayout({
            nativeEvent: {
              layout: { x: 0, y: 0, width: 390, height: VIEWPORT },
            },
          });
        }
        if (height !== newHeight) props.onContentSizeChange(390, newHeight);
      });
      height = newHeight;
    };
    const render = (change) => {
      data = { ...data, ...change };
      const element = (
        <List
          ref={ref}
          {...{ [dataProp]: data }}
          loadMoreItems={loadMoreItems}
          onRefresh={jest.fn()}
        />
      );
      act(() => {
        if (tree) tree.update(element);
        else tree = renderer.create(element);
      });
      const [mounted] = tree.root.findAllByType(FlatList);
      if (!mounted || mounted.instance !== list) height = undefined;
      list = mounted ? mounted.instance : null;
      if (list) layOut();
    };
    const user = { profile_image_urls: {} };
    const receive = (ids, nextUrl) =>
      render({
        items: [
          ...data.items,
          ...ids.map((id) => ({ id, user: { ...user, id } })),
        ],
        loading: false,
        loaded: true,
        refreshing: false,
        nextUrl,
      });

    render();
    render({ loading: true });
    expect(list).toBe(null);
    receive([1, 2], 'page-2');
    expect(requests).toEqual(['page-2']);

    const firstList = list;
    render({ loading: true });
    receive([3, 4], 'page-3');
    render({
      items: [],
      loading: true,
      loaded: false,
      refreshing: true,
      nextUrl: null,
    });
    expect(list).toBe(firstList);
    expect(list.props.refreshControl.props.refreshing).toBe(true);

    requests = [];
    receive([1, 2], 'page-2');
    expect(requests).toEqual(['page-2']);
    expect(ref.current).toBe(list);

    // Only a first page gets a new list.
    const secondList = list;
    render({ loading: true });
    receive([3, 4], 'page-3');
    expect(list).toBe(secondList);
    act(() => tree.unmount());
  });
});

describe('failed "load more"', () => {
  const VIEWPORT = 600;
  const FOOTER = 30;

  // Reports the layout the native side would measure: the rows plus the footer.
  const layOut = (tree) => {
    const { data, ListFooterComponent, onContentSizeChange } =
      tree.root.findByType(FlatList).props;
    expect(onContentSizeChange).toBeUndefined();
    const height = data.length * 1000 + (ListFooterComponent() ? FOOTER : 0);
    const { props } = tree.root.findByType(ScrollView);
    act(() => {
      props.onLayout({
        nativeEvent: { layout: { x: 0, y: 0, width: 390, height: VIEWPORT } },
      });
      props.onContentSizeChange(390, height);
    });
    return height;
  };

  const scrollTo = (tree, y, height) =>
    act(() => {
      tree.root.findByType(ScrollView).props.onScroll({
        timeStamp: Date.now(),
        nativeEvent: {
          contentOffset: { x: 0, y },
          contentSize: { width: 390, height },
          layoutMeasurement: { width: 390, height: VIEWPORT },
        },
      });
    });

  it.each([
    ['illustration', IllustList],
    ['novel', NovelList],
    ['comment', CommentList],
  ])(
    'requests the %s page once per visit to the end of the list',
    (_name, List) => {
      let tree;
      let data = {
        items: [{ id: 1, user: { id: 2, profile_image_urls: {} } }],
        nextUrl: 'page-2',
        loading: false,
        loaded: true,
        refreshing: false,
      };
      const render = (change) => {
        data = { ...data, ...change };
        const element = (
          <List {...listProps} data={data} loadMoreItems={loadMoreItems} />
        );
        act(() => {
          if (tree) tree.update(element);
          else tree = renderer.create(element);
        });
      };
      // Like the screens: one request at a time, and every one of them fails.
      const requests = [];
      const loadMoreItems = () => {
        if (!data.loading) requests.push(data.nextUrl);
      };
      const failPendingRequest = () => {
        render({ loading: true, error: false });
        layOut(tree);
        render({ loading: false, error: true });
        return layOut(tree);
      };

      render();
      scrollTo(tree, 1000 - VIEWPORT, layOut(tree));
      expect(requests).toHaveLength(1);

      let height = failPendingRequest();
      scrollTo(tree, height - VIEWPORT, height);
      expect(requests).toHaveLength(1);

      scrollTo(tree, 0, height);
      scrollTo(tree, height - VIEWPORT, height);
      expect(requests).toHaveLength(2);

      height = failPendingRequest();
      expect(requests).toHaveLength(2);
      act(() => tree.unmount());
    },
  );
});
