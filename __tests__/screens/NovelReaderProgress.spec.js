import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { createStore, combineReducers } from 'redux';
import { Provider } from 'react-redux';
import readingProgress from '../../src/common/reducers/readingProgress';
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
      getPage: () => getViewer().items[getViewer().index],
      goTo: (index) => act(() => getViewer().onIndexChange(index)),
      close: () => act(() => tree.unmount()),
    };
  };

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
