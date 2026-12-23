import React from 'react';
import { StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { applyMiddleware, combineReducers, createStore } from 'redux';
import { Provider } from 'react-redux';
import createSagaMiddleware from 'redux-saga';
import { all } from 'redux-saga/effects';
import pixiv from '../../src/common/helpers/apiClient';
import bookmarkNovel from '../../src/common/reducers/bookmarkNovel';
import entities from '../../src/common/reducers/entities';
import likeButtonSettings from '../../src/common/reducers/likeButtonSettings';
import readingProgress from '../../src/common/reducers/readingProgress';
import readingSettings from '../../src/common/reducers/readingSettings';
import {
  watchBookmarkNovel,
  watchUnbookmarkNovel,
} from '../../src/common/sagas/bookmarkNovel';
import { watchFetchNovelDetail } from '../../src/common/sagas/novelDetail';
import NovelReader from '../../src/screens/Shared/NovelReader';

jest.mock('react-native-paper', () => ({
  withTheme: (Comp) => (props) => (
    <Comp {...props} theme={{ colors: { background: '#000' } }} />
  ),
  Button: 'Button',
}));
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Comp) => (props) => <Comp {...props} i18n={{}} />,
}));
jest.mock('../../src/components/withWindowWidth', () => (Comp) => Comp);
jest.mock('../../src/components/NovelViewer', () => 'NovelViewer');
jest.mock('../../src/components/PXHeader', () => () => null);
jest.mock('../../src/components/Loader', () => () => null);
jest.mock('../../src/components/EmptyStateView', () => 'EmptyStateView');
jest.mock('react-native-vector-icons/MaterialIcons', () => {
  const { Component } = require('react');
  return class Icon extends Component {
    render() {
      return null;
    }
  };
});

const RED = 'rgb(255,102,102)';
const HEART = 'novel-reader-floating-bookmark-button';
const novelId = 101;
const novel = (isBookmarked) => ({
  id: novelId,
  title: 'Novel',
  is_bookmarked: isBookmarked,
  user: { id: 9 },
});

describe('NovelReader opened for a novel that is not in the store', () => {
  let task;
  let tree;

  const openReader = async (novelText = { loaded: true, text: 'one' }) => {
    const sagaMiddleware = createSagaMiddleware();
    const store = createStore(
      combineReducers({
        bookmarkNovel,
        entities,
        likeButtonSettings,
        readingProgress,
        readingSettings,
        novelSettings: (state = { fontSize: 16, lineHeight: 1.5 }) => state,
        novelText: (state = { [novelId]: novelText }) => state,
      }),
      applyMiddleware(sagaMiddleware),
    );
    task = sagaMiddleware.run(function* root() {
      yield all([
        watchFetchNovelDetail(),
        watchBookmarkNovel(),
        watchUnbookmarkNovel(),
      ]);
    });
    await act(async () => {
      tree = renderer.create(
        <Provider store={store}>
          <NovelReader novelId={novelId} />
        </Provider>,
      );
    });
  };
  const showHeader = () =>
    act(() => tree.root.findByType('NovelViewer').props.onToggleHeader());
  const findHearts = () =>
    tree.root.findAll(
      (node) =>
        typeof node.type === 'string' && node.props.testID === HEART,
    );
  const isRed = () =>
    StyleSheet.flatten(
      tree.root.findAll((node) => node.props.name === 'favorite')[0].props
        .style,
    ).color === RED;
  const tapHeart = () =>
    act(async () =>
      tree.root
        .findAll((node) => node.props.testID === HEART && node.props.onPress)[0]
        .props.onPress(),
    );

  beforeEach(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers();
  });

  afterEach(() => {
    act(() => tree.unmount());
    task.cancel();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  test.each([true, false])(
    'shows its real like state %s and can change it',
    async (isBookmarked) => {
      jest
        .spyOn(pixiv, 'novelDetail')
        .mockResolvedValue({ novel: novel(isBookmarked) });
      const add = jest.spyOn(pixiv, 'bookmarkNovel').mockResolvedValue({});
      const remove = jest.spyOn(pixiv, 'unbookmarkNovel').mockResolvedValue({});
      await openReader();
      showHeader();
      expect(isRed()).toBe(isBookmarked);

      await tapHeart();
      expect(isRed()).toBe(!isBookmarked);
      expect(add).toHaveBeenCalledTimes(isBookmarked ? 0 : 1);
      expect(remove).toHaveBeenCalledTimes(isBookmarked ? 1 : 0);
    },
  );

  test('turns the heart back when the like fails', async () => {
    jest.spyOn(pixiv, 'novelDetail').mockResolvedValue({ novel: novel(false) });
    jest.spyOn(pixiv, 'bookmarkNovel').mockRejectedValue('offline');
    await openReader();
    showHeader();
    await tapHeart();

    expect(isRed()).toBe(false);
  });

  test('shows no heart while the like state is unknown', async () => {
    jest.spyOn(pixiv, 'novelDetail').mockRejectedValue('offline');
    await openReader();
    showHeader();

    expect(findHearts()).toHaveLength(0);
  });

  test('asks for the like state again on retry', async () => {
    const novelDetail = jest
      .spyOn(pixiv, 'novelDetail')
      .mockRejectedValue('offline');
    await openReader({ loaded: true });
    expect(novelDetail).toHaveBeenCalledTimes(1);

    const { actionButton } = tree.root.findByType('EmptyStateView').props;
    await act(async () => actionButton.props.onPress());
    expect(novelDetail).toHaveBeenCalledTimes(2);
  });
});
