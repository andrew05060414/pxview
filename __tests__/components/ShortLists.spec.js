import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Dimensions, FlatList, ScrollView, StyleSheet } from 'react-native';
import CellRenderer from '@react-native/virtualized-lists/Lists/VirtualizedListCellRenderer';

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
jest.mock('../../src/components/PXThumbnailTouchable', () => 'Thumbnail');
jest.mock('../../src/components/PXThumbnail', () => 'Thumbnail');
jest.mock('../../src/components/LoadFailedView', () => 'LoadFailedView');
jest.mock('../../src/components/ViewMoreButton', () => 'ViewMoreButton');
jest.mock('../../src/components/IllustItem', () => 'IllustItem');
jest.mock('../../src/components/NovelItem', () => 'NovelItem');
jest.mock('../../src/containers/FollowButtonContainer', () => 'FollowButton');

import IllustList from '../../src/components/IllustList';
import Loader from '../../src/components/Loader';
import NovelList from '../../src/components/NovelList';
import SimpleUserList from '../../src/components/SimpleUserList';
import UserList from '../../src/components/UserList';
import { getResponsiveGridColumns } from '../../src/common/helpers/gridColumns';

const VIEWPORT = 600;
const ROW = 100;
const LOADER = 30;
const BUTTON = 60;

const lists = [
  ['illustrations', IllustList, 'data'],
  ['novels', NovelList, 'data'],
  ['users with previews', UserList, 'userList'],
  ['users without previews', SimpleUserList, 'data'],
];

// Shows a list and reports its layout as the native side does: every view once
// per frame it gets, all views of one commit together.
const openList = (List, dataProp, { isSizeFirst = false, ...props } = {}) => {
  const emptyData = {
    items: [],
    nextUrl: null,
    loading: false,
    loaded: false,
    refreshing: false,
    error: false,
  };
  const requests = [];
  let data = emptyData;
  let tree;
  let handled = 0;
  let nextId = 1;
  let native = {};

  const list = () => tree.root.findAllByType(FlatList)[0];
  const find = (type) => tree.root.findAllByType(type);
  const perRow =
    List === IllustList
      ? getResponsiveGridColumns(Dimensions.get('window').width)
      : 1;

  const update = () => {
    // Like a screen, whose callback knows the state of its last render only.
    const { loading, nextUrl } = data;
    const element = (
      <List
        {...{ [dataProp]: data }}
        loadMoreItems={() => {
          if (!loading && nextUrl) requests.push(nextUrl);
        }}
        onRefresh={() => {}}
        {...props}
      />
    );
    act(() => {
      if (tree) tree.update(element);
      else tree = renderer.create(element);
    });
  };

  const getContentHeight = () => {
    const cells = tree.root.findByType(ScrollView).props.children;
    const { flexGrow } =
      StyleSheet.flatten(list().props.contentContainerStyle) || {};
    let height = cells.reduce((sum, { key, type, props: { style } }) => {
      if (type === CellRenderer) return sum + ROW;
      return `${key}`.startsWith('$spacer') ? sum + style.height : sum;
    }, 0);
    if (find(Loader).length) height += LOADER;
    if (find('ViewMoreButton').length) height += BUTTON;
    return Math.max(height, flexGrow ? VIEWPORT : 0);
  };

  const layOut = () => {
    if (!list()) return false;
    if (native.list !== list().instance) {
      native = { list: list().instance, cells: new Map() };
    }
    const { props: scrollProps } = tree.root.findByType(ScrollView);
    const events = [];
    if (!native.isLaidOut) {
      native.isLaidOut = true;
      const layout = { x: 0, y: 0, width: 390, height: VIEWPORT };
      events.push(() => scrollProps.onLayout({ nativeEvent: { layout } }));
    }
    tree.root.findAllByType(CellRenderer).forEach((cell) => {
      const { cellKey, index } = cell.props;
      const [view] = cell.findAll(
        ({ type, props: { onLayout } }) => typeof type === 'string' && onLayout,
      );
      if (!view || native.cells.get(cellKey) === index) return;
      native.cells.set(cellKey, index);
      const layout = { x: 0, y: index * ROW, width: 390, height: ROW };
      events.push(() => view.props.onLayout({ nativeEvent: { layout } }));
    });
    const height = getContentHeight();
    if (native.height !== height) {
      native.height = height;
      const event = () => scrollProps.onContentSizeChange(390, height);
      if (isSizeFirst) events.unshift(event);
      else events.push(event);
    }
    if (events.length) act(() => events.forEach((event) => event()));
    return events.length > 0;
  };

  // Until nothing moves any more. A request shows up in the next render.
  const settle = () => {
    let isMoving = true;
    while (isMoving) {
      isMoving = layOut();
      const timers = jest.getTimerCount();
      act(() => jest.runOnlyPendingTimers());
      isMoving = isMoving || timers > 0;
      if (requests.length > handled) {
        expect(requests).toHaveLength(handled + 1);
        handled += 1;
        data = { ...data, loading: true, error: false };
        update();
        isMoving = true;
      }
    }
  };

  const change = (newData) => {
    data = { ...data, ...newData };
    update();
    settle();
  };

  const receive = (rows) => {
    const page = Number((data.nextUrl || 'page-1').split('-')[1]);
    const ids = Array.from({ length: rows * perRow }, () => {
      nextId += 1;
      return nextId;
    });
    change({
      items: [
        ...data.items,
        ...ids.map((id) => ({ id, user: { id, profile_image_urls: {} } })),
      ],
      loading: false,
      loaded: true,
      refreshing: false,
      nextUrl: `page-${page + 1}`,
    });
  };

  const fetchFirstPage = (refreshing) =>
    change({ ...emptyData, loading: true, refreshing });

  fetchFirstPage(false);

  return {
    requests,
    find,
    change,
    fetchFirstPage,
    receive,
    getItems: () => data.items,
    // Answers every request with a page of so many visible rows.
    receiveAll: (rows) => {
      for (let i = 0; i < 20 && data.loading; i += 1) receive(rows);
    },
    fail: () => change({ loading: false, error: true, refreshing: false }),
    scrollTo: (y) => {
      const { props: scrollProps } = tree.root.findByType(ScrollView);
      act(() =>
        scrollProps.onScroll({
          timeStamp: 1,
          nativeEvent: {
            contentOffset: { x: 0, y },
            contentSize: { width: 390, height: native.height },
            layoutMeasurement: { width: 390, height: VIEWPORT },
          },
        }),
      );
      settle();
    },
    getEnd: () => native.height - VIEWPORT,
    pressViewMore: () => {
      act(() => find('ViewMoreButton')[0].props.onPress());
      settle();
    },
    close: () => act(() => tree.unmount()),
  };
};

const pages = (first, last) =>
  Array.from({ length: last - first + 1 }, (_, i) => `page-${first + i}`);

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe.each(lists)('a list of %s', (_name, List, dataProp) => {
  describe.each([
    ['last', false],
    ['first', true],
  ])('that learns the height of its content %s', (_order, isSizeFirst) => {
    const open = (props) => openList(List, dataProp, { isSizeFirst, ...props });

    it('loads pages until its rows fill the screen', () => {
      const list = open();
      list.receive(2);
      expect(list.requests).toEqual(['page-2']);
      list.receive(2);
      list.receive(0);
      // six rows are as high as the screen, which cannot be scrolled yet
      list.receive(2);
      expect(list.requests).toEqual(pages(2, 5));
      list.receive(2);
      expect(list.requests).toEqual(pages(2, 5));
      expect(list.find('ViewMoreButton')).toHaveLength(0);
      list.close();
    });

    it('loads nothing if the first page fills the screen', () => {
      const list = open();
      // more rows than are rendered and measured at once
      list.receive(8);
      expect(list.requests).toEqual([]);
      list.change({ items: [...list.getItems()] });
      expect(list.requests).toEqual([]);
      list.close();
    });

    it('asks after five pages without a visible row', () => {
      const list = open();
      list.receive(0);
      list.receiveAll(0);
      expect(list.requests).toEqual(pages(2, 6));

      list.pressViewMore();
      expect(list.requests).toEqual(pages(2, 7));
      expect(list.find('ViewMoreButton')).toHaveLength(0);
      list.receiveAll(0);
      expect(list.requests).toEqual(pages(2, 11));
      expect(list.find('ViewMoreButton')).toHaveLength(1);

      list.pressViewMore();
      list.receive(8);
      expect(list.requests).toEqual(pages(2, 12));
      expect(list.find('ViewMoreButton')).toHaveLength(0);
      list.close();
    });

    it('does not repeat a failed page by itself', () => {
      const list = open();
      list.receive(1);
      list.receive(1);
      expect(list.requests).toEqual(['page-2', 'page-3']);
      list.fail();
      list.change({ items: list.getItems().slice(1) });
      expect(list.requests).toEqual(['page-2', 'page-3']);

      list.pressViewMore();
      expect(list.requests).toEqual(['page-2', 'page-3', 'page-3']);
      list.fail();
      expect(list.requests).toHaveLength(3);
      list.pressViewMore();
      list.receive(1);
      expect(list.requests.slice(3)).toEqual(['page-3', 'page-4']);
      list.close();
    });

    it('offers one way to go on if a page fails and nothing is shown', () => {
      const list = open();
      list.receive(0);
      list.fail();
      expect(list.requests).toEqual(['page-2']);
      expect(list.find('LoadFailedView')).toHaveLength(1);
      expect(list.find('ViewMoreButton')).toHaveLength(0);
      list.close();
    });

    it.each([
      ['a refresh', true],
      ['another ranking or search', false],
    ])('counts its pages again after %s', (_reason, refreshing) => {
      const list = open();
      list.receive(0);
      list.receiveAll(0);
      list.fetchFirstPage(refreshing);
      expect(list.requests).toEqual(pages(2, 6));
      list.receive(0);
      list.receiveAll(0);
      expect(list.requests).toEqual([...pages(2, 6), ...pages(2, 6)]);
      list.close();
    });

    it('counts its pages again after a changed filter', () => {
      const list = open();
      list.receive(5);
      list.receive(0);
      list.receive(0);
      expect(list.requests).toEqual(pages(2, 4));

      // hides most rows while page 4 is on its way
      list.change({ items: list.getItems().slice(-1) });
      expect(list.requests).toEqual(pages(2, 4));
      list.receiveAll(0);
      expect(list.requests).toEqual(pages(2, 9));

      // hides the last row while the button is shown
      list.change({ items: [] });
      expect(list.requests).toEqual(pages(2, 10));
      list.close();
    });

    it('loads nothing if a filter shows enough rows again', () => {
      const list = open();
      list.receive(8);
      const items = list.getItems();
      list.change({ items: items.slice(0, 1) });
      list.receiveAll(0);
      expect(list.requests).toEqual(pages(2, 6));
      list.change({ items });
      expect(list.requests).toEqual(pages(2, 6));
      list.close();
    });

    it('is a preview with maxItems, which loads nothing', () => {
      if (List !== NovelList && List !== IllustList) return;
      const list = open({ maxItems: 3 });
      list.receive(2);
      expect(list.requests).toEqual([]);
      expect(list.find('ViewMoreButton')).toHaveLength(0);
      list.close();
    });
  });

  it('asks after five pages without a visible row at its end', () => {
    const list = openList(List, dataProp);
    list.receive(20);
    expect(list.requests).toEqual([]);

    list.scrollTo(list.getEnd());
    expect(list.requests).toEqual(['page-2']);
    list.receiveAll(0);
    expect(list.requests).toEqual(pages(2, 6));
    expect(list.find('ViewMoreButton')).toHaveLength(1);

    // The list moves back when the footer is gone.
    list.scrollTo(list.getEnd() - BUTTON);
    expect(list.requests).toEqual(pages(2, 6));
    list.scrollTo(0);
    list.scrollTo(list.getEnd());
    list.receiveAll(0);
    expect(list.requests).toEqual(pages(2, 11));
    list.close();
  });

  it('shows the loader only during a request', () => {
    const list = openList(List, dataProp);
    list.receive(20);
    expect(list.find(Loader)).toHaveLength(0);

    list.scrollTo(list.getEnd());
    expect(list.find(Loader).map(({ props }) => props.style)).toEqual([null]);

    // Another height, so FlatList reports the end again.
    list.fail();
    expect(list.find(Loader)).toHaveLength(0);
    expect(list.find('ViewMoreButton')).toHaveLength(1);
    expect(list.requests).toEqual(['page-2']);

    list.scrollTo(0);
    list.scrollTo(list.getEnd());
    expect(list.requests).toEqual(['page-2', 'page-2']);
    list.fail();
    list.pressViewMore();
    expect(list.requests).toEqual(['page-2', 'page-2', 'page-2']);
    list.close();
  });
});

describe('a list whose pages take many requests', () => {
  it('loads one page by itself, then one for each press', () => {
    const list = openList(NovelList, 'data', { maxAutoPages: 1 });
    list.receive(1);
    expect(list.requests).toEqual(['page-2']);
    list.receive(1);
    expect(list.requests).toEqual(['page-2']);

    list.pressViewMore();
    expect(list.requests).toEqual(pages(2, 3));
    list.receive(1);
    expect(list.requests).toEqual(pages(2, 3));
    expect(list.find('ViewMoreButton')).toHaveLength(1);
    list.close();
  });
});
