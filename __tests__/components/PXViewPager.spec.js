import React, { useEffect } from 'react';
import { Dimensions, FlatList, Platform, View } from 'react-native';
import ViewPager from 'react-native-pager-view';
import renderer, { act } from 'react-test-renderer';
import Loader from '../../src/components/Loader';
import PXViewPager from '../../src/components/PXViewPager';

const onMount = jest.fn();
const onUnmount = jest.fn();

const Page = ({ id }) => {
  useEffect(() => {
    onMount(id);
    return () => onUnmount(id);
  }, [id]);
  return null;
};

const makeItems = (...ids) => ids.map((id) => ({ id }));

describe('PXViewPager on iOS', () => {
  afterEach(() => jest.restoreAllMocks());

  test('stays on its page when the iPad is turned', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const listeners = [];
    jest
      .spyOn(Dimensions, 'addEventListener')
      .mockImplementation((_event, listener) => {
        listeners.push(listener);
        return { remove: () => {} };
      });
    const scrollToIndex = jest
      .spyOn(FlatList.prototype, 'scrollToIndex')
      .mockImplementation(() => {});
    const pager = () => (
      <PXViewPager
        items={makeItems(1, 2, 3)}
        index={2}
        keyExtractor={(item) => item.id.toString()}
        renderContent={() => <View />}
        onPageSelected={() => {}}
      />
    );
    let tree;
    act(() => {
      tree = renderer.create(pager());
    });
    expect(scrollToIndex).not.toHaveBeenCalled();
    act(() =>
      listeners.forEach((listener) =>
        listener({ window: { width: 1200, height: 800 } }),
      ),
    );
    expect(scrollToIndex).toHaveBeenCalledWith({ index: 2, animated: false });
    act(() => tree.unmount());
  });
});

describe('PXViewPager on Android', () => {
  let tree;
  const pager = (items, index) => (
    <PXViewPager
      items={items}
      index={index}
      keyExtractor={(item) => item.id.toString()}
      renderContent={({ item }) => (
        <View key={item.id}>
          <Page id={item.id} />
        </View>
      )}
      onPageSelected={() => {}}
    />
  );
  const update = (items, index) =>
    act(() => tree.update(pager(items, index)));
  // the direct children of the native pager, which are its pages
  const getPageKeys = () =>
    React.Children.map(
      tree.root.findByType(ViewPager).props.children,
      ({ key }) => key,
    );

  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'android');
    act(() => {
      tree = renderer.create(pager(makeItems(1, 2, 3), 1));
    });
    jest.clearAllMocks();
  });

  afterEach(() => {
    act(() => tree.unmount());
    jest.restoreAllMocks();
  });

  test('keeps the pages on screen when the list loads more items', () => {
    update(makeItems(1, 2, 3, 4, 5), 1);
    expect(getPageKeys()).toHaveLength(5);
    expect(onMount).not.toHaveBeenCalled();
    expect(onUnmount).not.toHaveBeenCalled();
  });

  test('a page keeps its key when its placeholder is replaced', () => {
    update(makeItems(1, 2, 3, 4), 1);
    const keys = getPageKeys();
    update(makeItems(1, 2, 3, 4), 2);
    expect(onMount.mock.calls).toEqual([[4]]);
    expect(onUnmount.mock.calls).toEqual([[1]]);
    expect(getPageKeys()).toEqual(keys);
  });

  test('starts over at the index when an item is removed', () => {
    update(makeItems(1, 3), 1);
    expect(onUnmount).toHaveBeenCalledWith(3);
    expect(onMount).toHaveBeenCalledWith(3);
    expect(tree.root.findByType(ViewPager).props.initialPage).toBe(1);
  });

  test('a long list has loaders only next to the rendered pages', () => {
    const items = makeItems(...Array.from({ length: 300 }, (_, i) => i));
    update(items, 5);
    expect(getPageKeys()).toHaveLength(300);
    expect(tree.root.findAllByType(Page).map(({ props }) => props.id)).toEqual(
      [4, 5, 6],
    );
    expect(tree.root.findAllByType(Loader)).toHaveLength(2);
  });
});
