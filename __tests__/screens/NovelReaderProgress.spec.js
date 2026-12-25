import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { createStore, combineReducers } from 'redux';
import { Provider } from 'react-redux';
import readingProgress from '../../src/common/reducers/readingProgress';
import readingProgressInfo from '../../src/common/reducers/readingProgressInfo';
import readingSettings from '../../src/common/reducers/readingSettings';
import { setSettings } from '../../src/common/actions/readingSettings';
import { READING_DIRECTION_TYPES } from '../../src/common/constants';
import NovelReader from '../../src/screens/Shared/NovelReader';

jest.mock('react-native-paper', () => ({
  withTheme: (Comp) => (props) => (
    <Comp {...props} theme={{ colors: { background: '#000' } }} />
  ),
  Button: () => null,
}));
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Comp) => Comp,
}));
jest.mock('../../src/components/withWindowWidth', () => (Comp) => Comp);
jest.mock('../../src/components/NovelViewer', () => 'NovelViewer');
jest.mock('../../src/components/PXHeader', () => () => null);
jest.mock('../../src/components/HeaderTextTitle', () => () => null);
jest.mock('../../src/components/HeaderSettingsButton', () => () => null);
jest.mock('../../src/components/BookmarkNovelButton', () => () => null);
jest.mock('../../src/components/Loader', () => () => null);
jest.mock('../../src/components/EmptyStateView', () => () => null);

const { LEFT_TO_RIGHT, RIGHT_TO_LEFT } = READING_DIRECTION_TYPES;
const novelId = 101;

const TEXT = 'one[newpage]two[newpage]three[newpage]four[newpage]five';

describe('NovelReader progress', () => {
  const createReaderStore = (direction, savedProgress = {}) =>
    createStore(
      combineReducers({
        readingProgress,
        readingProgressInfo,
        readingSettings,
        entities: (state = {}) => state,
        novelSettings: (state = { fontSize: 16, lineHeight: 1.5 }) => state,
        novelText: (state = {}, action) =>
          action.type === 'SET_TEXT'
            ? { [novelId]: { loaded: true, text: action.text } }
            : state,
      }),
      {
        readingProgress: savedProgress,
        readingSettings: { novelReadingDirection: direction },
        novelText: { [novelId]: { loaded: true, text: TEXT } },
      },
    );

  const openReader = (store) => {
    let tree;
    act(() => {
      tree = renderer.create(
        <Provider store={store}>
          <NovelReader novelId={novelId} />
        </Provider>,
      );
    });
    const getViewer = () => tree.root.findByType('NovelViewer').props;
    return {
      getViewer,
      restart: () => act(() => tree.root.findAll((node) => node.props.testID === 'novel-restart')[0].props.onPress()),
      getHints: () => tree.root.findAll((node) => node.props.testID === 'novel-resume-hint'),
      getPage: () => getViewer().items[getViewer().index],
      goTo: (index) => act(() => getViewer().onIndexChange(index)),
      close: () => act(() => tree.unmount()),
    };
  };

  test('RTL short last page updates totals at equal anchors, while neighbor preloads never save', () => {
    const store = createReaderStore(RIGHT_TO_LEFT);
    const reader = openReader(store);
    const short = { ratio: 1, end: true, measured: true };
    const viewer = reader.getViewer();
    act(() => viewer.onMeasuredProgress(0, short));
    expect(store.getState().readingProgressInfo.byId).toEqual({});
    reader.goTo(0);
    act(() => reader.getViewer().onMeasuredProgress(0, short));
    expect(store.getState().readingProgress[novelId]).toEqual({ page: 4 });
    const info = store.getState().readingProgressInfo.byId[novelId];
    expect(info).toEqual({ tenths: 1000, completed: true, updatedAt: expect.any(Number) });
    act(() => reader.getViewer().onMeasuredProgress(0, short));
    expect(store.getState().readingProgressInfo.byId[novelId]).toBe(info);
    reader.close();
  });

  test('explicit restart resets the logical first page and ignores a late callback from the old viewer', () => {
    const store = createReaderStore(RIGHT_TO_LEFT, { [novelId]: { page: 3, block: 2, offset: .4 } });
    const reader = openReader(store);
    const oldViewer = reader.getViewer();
    act(() => oldViewer.onResumeReady(oldViewer.index));
    reader.restart();
    expect(reader.getPage()).toBe('one');
    expect(store.getState().readingProgress[novelId]).toBeUndefined();
    act(() => oldViewer.onPositionChange(oldViewer.index, { block: 12, offset: .9 },
      { ratio: .98, measured: true }));
    expect(store.getState().readingProgress[novelId]).toBeUndefined();
    act(() => reader.getViewer().onPositionChange(4, { block: 1, offset: .2 },
      { ratio: .2, measured: true }));
    expect(store.getState().readingProgress[novelId]).toEqual({ page: 0, block: 1, offset: .2 });
    reader.close();
  });

  test('resume hint waits for a confirmed place and disappears after three seconds', () => {
    jest.useFakeTimers();
    try {
      const reader = openReader(createReaderStore(LEFT_TO_RIGHT, { [novelId]: { pageIndex: 2 } }));
      expect(reader.getHints()).toHaveLength(0);
      act(() => reader.getViewer().onResumeReady(1));
      expect(reader.getHints()).toHaveLength(0);
      act(() => reader.getViewer().onResumeReady(2));
      expect(reader.getHints().length).toBeGreaterThan(0);
      act(() => jest.advanceTimersByTime(2999));
      expect(reader.getHints().length).toBeGreaterThan(0);
      act(() => jest.advanceTimersByTime(1));
      expect(reader.getHints()).toHaveLength(0);
      reader.close();
    } finally { jest.useRealTimers(); }
  });

  const setDirection = (store, novelReadingDirection) =>
    store.dispatch(setSettings({ novelReadingDirection }));

  test.each([
    [LEFT_TO_RIGHT, RIGHT_TO_LEFT, 1, 'two'],
    [RIGHT_TO_LEFT, LEFT_TO_RIGHT, 1, 'four'],
  ])(
    'reopens the page read in %s after switching to %s, and back',
    (from, to, index, page) => {
      const store = createReaderStore(from);
      const reader = openReader(store);
      reader.goTo(index);
      expect(reader.getPage()).toBe(page);
      reader.close();

      setDirection(store, to);
      const switchedReader = openReader(store);
      expect(switchedReader.getPage()).toBe(page);
      switchedReader.close();

      setDirection(store, from);
      expect(openReader(store).getPage()).toBe(page);
    },
  );

  test.each([
    [LEFT_TO_RIGHT, LEFT_TO_RIGHT, 1],
    [LEFT_TO_RIGHT, RIGHT_TO_LEFT, 1],
    [RIGHT_TO_LEFT, RIGHT_TO_LEFT, 3],
    [RIGHT_TO_LEFT, LEFT_TO_RIGHT, 3],
  ])(
    'reopens the page read in %s in %s after the novel changed its length',
    (from, to, index) => {
      const store = createReaderStore(from);
      const reader = openReader(store);
      reader.goTo(index);
      expect(reader.getPage()).toBe('two');
      reader.close();
      setDirection(store, to);

      store.dispatch({
        type: 'SET_TEXT',
        text: `${TEXT}[newpage]six[newpage]seven`,
      });
      const longerReader = openReader(store);
      expect(longerReader.getPage()).toBe('two');
      longerReader.close();

      store.dispatch({ type: 'SET_TEXT', text: 'one' });
      expect(openReader(store).getPage()).toBe('one');
    },
  );

  test.each([
    [LEFT_TO_RIGHT, 'two'],
    [RIGHT_TO_LEFT, 'four'],
  ])(
    'uses the list index saved by older versions as it is in %s',
    (direction, page) => {
      const store = createReaderStore(direction, {
        [novelId]: { pageIndex: 1 },
      });
      expect(openReader(store).getPage()).toBe(page);
    },
  );
});
