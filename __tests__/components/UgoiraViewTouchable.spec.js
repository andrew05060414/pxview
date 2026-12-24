import React from 'react';
import { TouchableWithoutFeedback } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { useIsFocused } from '@react-navigation/native';
import RNFetchBlob from 'react-native-blob-util';
import { unzip } from 'react-native-zip-archive';
import { createStore, combineReducers } from 'redux';
import { Provider } from 'react-redux';
import ugoiraMetaReducer from '../../src/common/reducers/ugoiraMeta';
import {
  fetchUgoiraMetaSuccess,
  fetchUgoiraMetaFailure,
} from '../../src/common/actions/ugoiraMeta';
import UgoiraViewTouchable from '../../src/components/UgoiraViewTouchable';
import UgoiraView from '../../src/components/UgoiraView';
import OverlayPlayIcon from '../../src/components/OverlayPlayIcon';

jest.mock('@react-navigation/native', () => ({ useIsFocused: jest.fn() }));
jest.mock('react-native-zip-archive', () => ({ unzip: jest.fn() }));
jest.mock('../../src/components/PXCacheImage', () => () => null);
jest.mock('../../src/components/UgoiraView', () => jest.fn(() => null));

const item = {
  id: 7,
  width: 100,
  height: 100,
  image_urls: { medium: 'https://i.pximg.net/7.jpg' },
};
const meta = {
  zipUrl: 'https://i.pximg.net/7_ugoira600x600.zip',
  frames: [
    { file: '000000.jpg', delay: 50 },
    { file: '000001.jpg', delay: 50 },
  ],
};
const allFrames = meta.frames.map(({ file }) => file);

describe('UgoiraViewTouchable', () => {
  let store;
  let tree;
  let flush;

  const settle = (fn = () => {}) =>
    act(async () => {
      fn();
    });
  const press = () =>
    settle(() => tree.root.findByType(TouchableWithoutFeedback).props.onPress());

  const element = (props) => (
    <Provider store={store}>
      <UgoiraViewTouchable item={item} isCurrentPage {...props} />
    </Provider>
  );
  const isPaused = () => !!tree.root.findByType(UgoiraView).props.paused;

  const respondWith = (status) => {
    flush = jest.fn();
    RNFetchBlob.config = jest.fn(() => ({
      fetch: jest.fn(() =>
        Object.assign(
          Promise.resolve({ info: () => ({ status }), path: () => '/z', flush }),
          { cancel: jest.fn() },
        ),
      ),
    }));
  };

  beforeEach(async () => {
    useIsFocused.mockReturnValue(true);
    unzip.mockReset().mockResolvedValue('/done');
    RNFetchBlob.fs.ls = jest.fn(() => Promise.reject(new Error('missing')));
    RNFetchBlob.fs.unlink = jest.fn(() => Promise.resolve());
    RNFetchBlob.fs.lstat = jest.fn(() => Promise.resolve([]));
    respondWith(200);
    store = createStore(combineReducers({ ugoiraMeta: ugoiraMetaReducer }));
    await settle(() => {
      tree = renderer.create(element());
    });
  });

  afterEach(() => settle(() => tree.unmount()));

  test('a tap after a failed metadata request retries instead of crashing', async () => {
    const playIcons = () => tree.root.findAllByType(OverlayPlayIcon).length;
    expect(playIcons()).toBe(1);
    await press();
    expect(playIcons()).toBe(0);
    await settle(() => store.dispatch(fetchUgoiraMetaFailure(item.id)));
    expect(playIcons()).toBe(1);
    await press();
    expect(playIcons()).toBe(0);
    expect(store.getState().ugoiraMeta[item.id].loading).toBe(true);
    await settle(() => store.dispatch(fetchUgoiraMetaSuccess(meta, item.id)));
    expect(tree.root.findAllByType(UgoiraView)).toHaveLength(1);
  });

  test('extracts again when an earlier extraction was cut short', async () => {
    RNFetchBlob.fs.ls.mockResolvedValue(allFrames.slice(0, 1));
    await press();
    await settle(() => store.dispatch(fetchUgoiraMetaSuccess(meta, item.id)));
    expect(RNFetchBlob.fs.unlink).toHaveBeenCalledTimes(1);
    expect(unzip).toHaveBeenCalledTimes(1);
  });

  test('plays complete frames from the cache without downloading', async () => {
    RNFetchBlob.fs.ls.mockResolvedValue(allFrames);
    await press();
    await settle(() => store.dispatch(fetchUgoiraMetaSuccess(meta, item.id)));
    expect(RNFetchBlob.config).not.toHaveBeenCalled();
    expect(tree.root.findAllByType(UgoiraView)).toHaveLength(1);
  });

  test('an HTTP error is not extracted and the next tap downloads again', async () => {
    respondWith(403);
    await press();
    await settle(() => store.dispatch(fetchUgoiraMetaSuccess(meta, item.id)));
    expect(unzip).not.toHaveBeenCalled();
    expect(flush).toHaveBeenCalled();
    expect(tree.root.findAllByType(OverlayPlayIcon)).toHaveLength(1);

    respondWith(200);
    await press();
    expect(tree.root.findAllByType(UgoiraView)).toHaveLength(1);
  });

  test('plays only on the current page of a focused screen', async () => {
    await press();
    await settle(() => store.dispatch(fetchUgoiraMetaSuccess(meta, item.id)));
    expect(isPaused()).toBe(false);

    await settle(() => tree.update(element({ isCurrentPage: false })));
    expect(isPaused()).toBe(true);
    await settle(() => tree.update(element()));
    expect(isPaused()).toBe(false);

    useIsFocused.mockReturnValue(false);
    await settle(() => tree.update(element()));
    expect(isPaused()).toBe(true);
    useIsFocused.mockReturnValue(true);
    await settle(() => tree.update(element()));
    expect(isPaused()).toBe(false);
  });

  test('stays paused by the user after leaving and coming back', async () => {
    await press();
    await settle(() => store.dispatch(fetchUgoiraMetaSuccess(meta, item.id)));
    await press();
    expect(isPaused()).toBe(true);

    await settle(() => tree.update(element({ isCurrentPage: false })));
    await settle(() => tree.update(element()));
    expect(isPaused()).toBe(true);
    await press();
    expect(isPaused()).toBe(false);
  });

  test('deletes the oldest frames beyond the limit, never its own', async () => {
    const path = (id) => `/cache/ugoira/${id}`;
    // oldest first; Android reports the time as a string
    const ids = [item.id, ...Array.from({ length: 32 }, (_, i) => 100 + i)];
    RNFetchBlob.fs.lstat.mockResolvedValue(
      ids.map((id, i) => ({
        filename: `${id}`,
        path: path(id),
        lastModified: `${999 + i}`,
      })),
    );
    await press();
    await settle(() => store.dispatch(fetchUgoiraMetaSuccess(meta, item.id)));
    const deleted = RNFetchBlob.fs.unlink.mock.calls
      .map(([deletedPath]) => deletedPath)
      .filter((deletedPath) => deletedPath.startsWith('/cache/ugoira/'));
    expect(deleted.sort()).toEqual([path(100), path(101)]);
    expect(tree.root.findAllByType(UgoiraView)).toHaveLength(1);
  });

  test('keeps the frames of a ugoira that was closed on another screen', async () => {
    await press();
    await settle(() => store.dispatch(fetchUgoiraMetaSuccess(meta, item.id)));
    const open = async (props) => {
      let screen;
      await settle(() => {
        screen = renderer.create(element(props));
      });
      return screen;
    };
    const same = await open();
    await settle(() => same.unmount());
    const other = { ...item, id: 8 };
    const next = await open({ item: other });

    // oldest first
    const path = (id) => `/cache/ugoira/${id}`;
    const ids = [
      item.id,
      ...Array.from({ length: 30 }, (_, i) => 100 + i),
      other.id,
    ];
    RNFetchBlob.fs.lstat.mockResolvedValue(
      ids.map((id, i) => ({
        filename: `${id}`,
        path: path(id),
        lastModified: `${100 + i}`,
      })),
    );
    await settle(() =>
      next.root.findByType(TouchableWithoutFeedback).props.onPress(),
    );
    await settle(() => store.dispatch(fetchUgoiraMetaSuccess(meta, other.id)));
    expect(unzip).toHaveBeenCalledTimes(2);
    expect(RNFetchBlob.fs.unlink).toHaveBeenCalledWith(path(100));
    expect(RNFetchBlob.fs.unlink).not.toHaveBeenCalledWith(path(item.id));
    await settle(() => next.unmount());
  });

  test('still plays when the old frames cannot be deleted', async () => {
    RNFetchBlob.fs.lstat.mockRejectedValue(new Error('failed'));
    await press();
    await settle(() => store.dispatch(fetchUgoiraMetaSuccess(meta, item.id)));
    expect(RNFetchBlob.fs.lstat).toHaveBeenCalled();
    expect(tree.root.findAllByType(UgoiraView)).toHaveLength(1);
  });
});
