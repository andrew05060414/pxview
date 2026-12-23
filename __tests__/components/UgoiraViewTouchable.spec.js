import React from 'react';
import { TouchableWithoutFeedback } from 'react-native';
import renderer, { act } from 'react-test-renderer';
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
    unzip.mockReset().mockResolvedValue('/done');
    RNFetchBlob.fs.ls = jest.fn(() => Promise.reject(new Error('missing')));
    RNFetchBlob.fs.unlink = jest.fn(() => Promise.resolve());
    respondWith(200);
    store = createStore(combineReducers({ ugoiraMeta: ugoiraMetaReducer }));
    await settle(() => {
      tree = renderer.create(
        <Provider store={store}>
          <UgoiraViewTouchable item={item} />
        </Provider>,
      );
    });
  });

  afterEach(() => settle(() => tree.unmount()));

  test('a tap after a failed metadata request retries instead of crashing', async () => {
    await press();
    await settle(() => store.dispatch(fetchUgoiraMetaFailure(item.id)));
    await press();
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
});
