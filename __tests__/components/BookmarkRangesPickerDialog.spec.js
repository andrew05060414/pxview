import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { createStore, combineReducers } from 'redux';
import { Provider } from 'react-redux';

jest.mock('react-native-loading-spinner-overlay', () => 'OverlaySpinner');
jest.mock('../../src/components/SingleChoiceDialog', () => 'SingleChoiceDialog');
jest.mock('../../src/components/Localization', () => {
  const ReactLib = require('react');
  return {
    connectLocalization: (Comp) => (props) =>
      ReactLib.createElement(Comp, {
        ...props,
        i18n: { searchLikes: 'Likes', searchLikesAll: 'All' },
      }),
  };
});

import IllustsDialog from '../../src/components/SearchIllustsBookmarkRangesPickerDialog';
import NovelsDialog from '../../src/components/SearchNovelsBookmarkRangesPickerDialog';
import searchIllustsBookmarkRanges from '../../src/common/reducers/searchIllustsBookmarkRanges';
import searchNovelsBookmarkRanges from '../../src/common/reducers/searchNovelsBookmarkRanges';
import {
  fetchSearchIllustsBookmarkRangesFailure,
  fetchSearchIllustsBookmarkRangesSuccess,
} from '../../src/common/actions/searchIllustsBookmarkRanges';
import {
  fetchSearchNovelsBookmarkRangesFailure,
  fetchSearchNovelsBookmarkRangesSuccess,
} from '../../src/common/actions/searchNovelsBookmarkRanges';

describe.each([
  [
    'illust',
    IllustsDialog,
    'searchIllustsBookmarkRanges',
    fetchSearchIllustsBookmarkRangesSuccess,
    fetchSearchIllustsBookmarkRangesFailure,
  ],
  [
    'novel',
    NovelsDialog,
    'searchNovelsBookmarkRanges',
    fetchSearchNovelsBookmarkRangesSuccess,
    fetchSearchNovelsBookmarkRangesFailure,
  ],
])('%s likes range dialog', (_type, Dialog, slice, success, failure) => {
  let store;
  let tree;

  const open = () =>
    act(() => {
      tree = renderer.create(
        <Provider store={store}>
          <Dialog navigationStateKey="key" word="miku" searchOptions={{}} />
        </Provider>,
      );
    });

  beforeEach(() => {
    store = createStore(
      combineReducers({
        searchIllustsBookmarkRanges,
        searchNovelsBookmarkRanges,
      }),
    );
  });

  afterEach(() => act(() => tree.unmount()));

  test('offers only "all" after a failed request and loads again on reopening', () => {
    open();
    expect(tree.root.findAllByType('OverlaySpinner')).toHaveLength(1);

    act(() => {
      store.dispatch(failure('key'));
    });
    expect(tree.root.findAllByType('OverlaySpinner')).toHaveLength(0);
    expect(tree.root.findByType('SingleChoiceDialog').props.items).toEqual([
      { value: '', label: 'All' },
    ]);

    act(() => tree.unmount());
    open();
    expect(store.getState()[slice].key.loading).toBe(true);
    act(() => {
      store.dispatch(
        success([{ bookmark_num_min: 10, bookmark_num_max: '*' }], 'key'),
      );
    });
    expect(tree.root.findByType('SingleChoiceDialog').props.items).toEqual([
      { value: 'bookmarkNumMin=10', label: '10+' },
    ]);
  });
});
