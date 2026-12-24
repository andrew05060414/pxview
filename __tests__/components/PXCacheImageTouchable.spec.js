import React from 'react';
import { Image } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import PXCacheImageTouchable from '../../src/components/PXCacheImageTouchable';
import PXTouchable from '../../src/components/PXTouchable';
import Loader from '../../src/components/Loader';

describe('PXCacheImageTouchable', () => {
  test('replaces the spinner with a retry when the image cannot be loaded', () => {
    const getSize = jest
      .spyOn(Image, 'getSizeWithHeaders')
      .mockImplementation(() => {});
    const onPress = jest.fn();
    let tree;
    act(() => {
      tree = renderer.create(
        <PXCacheImageTouchable
          uri="https://i.pximg.net/1.jpg"
          initWidth={300}
          initHeight={200}
          index={0}
          onPress={onPress}
        />,
      );
    });
    const failedCount = () =>
      tree.root.findAll(
        (node) =>
          node.type === 'View' && node.props.testID === 'image-load-failed',
      ).length;
    const press = () =>
      act(() => tree.root.findByType(PXTouchable).props.onPress());
    expect(tree.root.findAllByType(Loader)).toHaveLength(1);

    act(() => getSize.mock.calls[0][3](new Error('offline')));
    expect(tree.root.findAllByType(Loader)).toHaveLength(0);
    expect(failedCount()).toBe(1);

    press();
    expect(onPress).not.toHaveBeenCalled();
    expect(getSize).toHaveBeenCalledTimes(2);
    expect(failedCount()).toBe(0);

    act(() => getSize.mock.calls[1][2](600, 400));
    press();
    expect(onPress).toHaveBeenCalledWith(0);
    act(() => tree.unmount());
    getSize.mockRestore();
  });
});
