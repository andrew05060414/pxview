import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { StyleSheet, View } from 'react-native';
import { Provider } from 'react-redux';
import { applyMiddleware, combineReducers, createStore } from 'redux';
import BookmarkButton from '../../src/components/BookmarkButton';
import IllustItem from '../../src/components/IllustItem';
import NovelItem from '../../src/components/NovelItem';
import PXTouchable from '../../src/components/PXTouchable';
import * as illustActions from '../../src/common/actions/bookmarkIllust';
import * as novelActions from '../../src/common/actions/bookmarkNovel';
import { setSettings } from '../../src/common/actions/likeButtonSettings';
import {
  BOOKMARK_ILLUST,
  BOOKMARK_NOVEL,
  UNBOOKMARK_ILLUST,
  UNBOOKMARK_NOVEL,
} from '../../src/common/constants/actionTypes';
import {
  LIKE_BUTTON_ACTION_TYPES,
  MODAL_TYPES,
} from '../../src/common/constants';
import bookmarkIllust from '../../src/common/reducers/bookmarkIllust';
import bookmarkNovel from '../../src/common/reducers/bookmarkNovel';
import entities from '../../src/common/reducers/entities';
import likeButtonSettings from '../../src/common/reducers/likeButtonSettings';
import modal from '../../src/common/reducers/modal';
import { answerTo } from '../../src/common/sagas/flagRequest';

// As on a device. Without it react-redux falls back to passive effects, which
// leaves connected components inside connected rows without store updates.
jest.mock('react-redux', () => {
  Object.defineProperty(global.navigator, 'product', { value: 'ReactNative' });
  return jest.requireActual('react-redux');
});
jest.mock('../../src/components/PXImage', () => () => null);
jest.mock('react-native-vector-icons/MaterialIcons', () => 'MaterialIcons');
jest.mock('../../src/components/OverlayNovelPages', () => () => null);
jest.mock('../../src/components/OverlayMutedIndicator', () => () => null);
jest.mock('../../src/components/NovelListViewItem', () => () => null);

const ROWS = 30;
const RED = 'rgb(255,102,102)';

const createItems = () =>
  Object.fromEntries(
    Array.from({ length: ROWS }, (_, i) => [
      i + 1,
      {
        id: i + 1,
        title: `Work ${i + 1}`,
        is_bookmarked: false,
        image_urls: { square_medium: 'https://example.com/1.jpg' },
        tags: [],
        user: 10,
      },
    ]),
  );

const KINDS = [
  [
    'illusts',
    {
      like: illustActions.bookmarkIllust,
      succeed: illustActions.bookmarkIllustSuccess,
      LIKE: BOOKMARK_ILLUST,
      UNLIKE: UNBOOKMARK_ILLUST,
      idKey: 'illustId',
      modalType: MODAL_TYPES.BOOKMARK_ILLUST,
      renderRow: (id) => (
        <IllustItem
          key={id}
          illustId={id}
          index={id}
          numColumns={3}
          onPressItem={() => {}}
        />
      ),
    },
  ],
  [
    'novels',
    {
      like: novelActions.bookmarkNovel,
      succeed: novelActions.bookmarkNovelSuccess,
      LIKE: BOOKMARK_NOVEL,
      UNLIKE: UNBOOKMARK_NOVEL,
      idKey: 'novelId',
      modalType: MODAL_TYPES.BOOKMARK_NOVEL,
      renderRow: (id) => (
        <NovelItem
          key={id}
          novelId={id}
          index={id}
          numColumns={3}
          gridView
          onPressItem={() => {}}
        />
      ),
    },
  ],
];

describe.each(KINDS)('hearts of a list of %s', (entityType, kind) => {
  const { LIKE, UNLIKE, idKey, modalType, succeed, like, renderRow } = kind;
  let store;
  let sent;
  let tree;
  let renderSpy;

  // The answer to the last request for a work, as the sagas send it.
  const answer = (id, action) => {
    const request = sent.findLast(
      ({ type, payload }) =>
        (type === LIKE.REQUEST || type === UNLIKE.REQUEST) &&
        payload[idKey] === id,
    );
    store.dispatch(answerTo(request, action));
  };
  const accept = (id) => answer(id, succeed(id));
  const rollBack = (id) =>
    answer(id, { type: LIKE.FAILURE, payload: { [idKey]: id } });
  const heart = (id) => tree.root.findAllByType(BookmarkButton)[id - 1];
  const tap = (id) =>
    act(() => heart(id).findByType(PXTouchable).props.onPress());
  const longPress = (id) =>
    act(() => heart(id).findByType(PXTouchable).props.onLongPress());
  const isRed = (id) =>
    StyleSheet.flatten(
      heart(id).findAll((node) => node.props.name === 'favorite')[0].props
        .style,
    ).color === RED;
  const requests = () =>
    sent
      .filter(({ type }) => type === LIKE.REQUEST || type === UNLIKE.REQUEST)
      .map(({ type, payload }) => [type, payload[idKey]]);

  beforeEach(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers();
    sent = [];
    const logger = () => (next) => (action) => {
      sent.push(action);
      return next(action);
    };
    store = createStore(
      combineReducers({
        bookmarkIllust,
        bookmarkNovel,
        entities,
        likeButtonSettings,
        modal,
        highlightTags: (state = { items: [] }) => state,
        muteTags: (state = { items: [] }) => state,
        muteUsers: (state = { items: [] }) => state,
      }),
      {
        entities: {
          ...entities(undefined, { type: 'INIT' }),
          users: { 10: { id: 10, is_followed: false } },
          [entityType]: createItems(),
        },
      },
      applyMiddleware(logger),
    );
    renderSpy = jest.spyOn(BookmarkButton.prototype, 'render');
    act(() => {
      tree = renderer.create(
        <Provider store={store}>
          <View>
            {Array.from({ length: ROWS }, (_, i) => renderRow(i + 1))}
          </View>
        </Provider>,
      );
    });
    renderSpy.mockClear();
  });

  afterEach(() => {
    act(() => tree.unmount());
    renderSpy.mockRestore();
    jest.useRealTimers();
  });

  test('a second work can be liked while the first request is in flight', () => {
    tap(1);
    tap(2);

    expect(requests()).toEqual([
      [LIKE.REQUEST, 1],
      [LIKE.REQUEST, 2],
    ]);
    expect([isRed(1), isRed(2), isRed(3)]).toEqual([true, true, false]);

    longPress(3);
    expect(store.getState().modal.modalType).toBe(modalType);
  });

  test('a double tap on one work sends one request and keeps it red', () => {
    tap(1);
    tap(1);
    expect(requests()).toEqual([[LIKE.REQUEST, 1]]);
    expect(isRed(1)).toBe(true);

    // The answer for another work must not end the wait for this one.
    act(() => accept(2));
    tap(1);
    expect(requests()).toHaveLength(1);

    act(() => accept(1));
    expect(isRed(1)).toBe(true);
    tap(1);
    expect(requests()).toEqual([
      [LIKE.REQUEST, 1],
      [UNLIKE.REQUEST, 1],
    ]);
    expect(isRed(1)).toBe(false);
  });

  test('a rolled back like turns grey and can be tapped again', () => {
    tap(1);
    act(() => rollBack(1));
    expect(isRed(1)).toBe(false);

    // Request and rollback in one update leave no changed item to react to.
    act(() => {
      heart(1).findByType(PXTouchable).props.onPress();
      rollBack(1);
    });
    expect(isRed(1)).toBe(false);

    tap(1);
    expect(requests()).toEqual(Array(3).fill([LIKE.REQUEST, 1]));
    expect(isRed(1)).toBe(true);
  });

  test('one like renders only the heart that was tapped', () => {
    tap(1);
    expect(renderSpy).toHaveBeenCalledTimes(1);
    act(() => accept(1));
    expect(renderSpy).toHaveBeenCalledTimes(1);

    // Given elsewhere, for example on the detail page of the work.
    act(() => store.dispatch(like(5)));
    expect(renderSpy).toHaveBeenCalledTimes(2);
    expect(isRed(5)).toBe(true);
  });

  test('a changed like button setting still reaches every heart', () => {
    act(() =>
      store.dispatch(
        setSettings({ actionType: LIKE_BUTTON_ACTION_TYPES.EDIT_LIKE }),
      ),
    );
    expect(renderSpy).toHaveBeenCalledTimes(ROWS);
    tap(3);
    expect(requests()).toEqual([]);
    expect(store.getState().modal.modalType).toBe(modalType);
  });
});
