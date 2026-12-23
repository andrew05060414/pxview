import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { FlatList, ScrollView } from 'react-native';

jest.mock('react-native-paper', () => ({
  useTheme: () => ({ colors: { background: '#000000' } }),
  withTheme: (Component) => Component,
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
jest.mock('../../src/components/LoadFailedView', () => 'LoadFailedView');
jest.mock('../../src/components/IllustItem', () => 'IllustItem');
jest.mock('../../src/components/NovelItem', () => 'NovelItem');
jest.mock(
  '../../src/containers/FollowButtonContainer',
  () => 'FollowButtonContainer',
);

import CommentList from '../../src/components/CommentList';
import { IllustList } from '../../src/components/IllustList';
import { NovelList } from '../../src/components/NovelList';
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
