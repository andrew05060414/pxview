import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Provider } from 'react-redux';
import { combineReducers, createStore } from 'redux';
import { IllustList } from '../../src/components/IllustList';
import { NovelList } from '../../src/components/NovelList';
import { LocalizationContext } from '../../src/components/Localization/LocalizationProvider';
import PXTouchable from '../../src/components/PXTouchable';
import entities from '../../src/common/reducers/entities';
import { SCREENS } from '../../src/common/constants';

jest.mock('color', () => () => ({ alpha: () => ({ string: () => '#000' }) }));
jest.mock('../../src/components/PXImage', () => 'PXImage');
jest.mock('../../src/components/OverlayBookmarkIllustButton', () => () => null);
jest.mock('../../src/components/BookmarkNovelButton', () => () => null);

const createWork = (id) => ({
  id,
  title: `work ${id}`,
  user: 1,
  tags: [],
  image_urls: {},
  is_bookmarked: false,
});

const works = Object.fromEntries(
  [1, 2, 3, 4, 5].map((id) => [id, createWork(id)]),
);

const store = createStore(
  combineReducers({
    entities,
    highlightTags: () => ({ items: [] }),
    muteTags: () => ({ items: [] }),
    muteUsers: () => ({ items: [] }),
    likeButtonSettings: () => ({ isShowLikeCount: false }),
  }),
  { entities: { users: { 1: { id: 1 } }, illusts: works, novels: works } },
);

const getItems = (ids) => ids.map((id) => works[id]);

describe.each([
  // Three columns: a row is kept when the row above it goes away.
  ['illust', IllustList, SCREENS.Detail, 'illustId', [4, 5]],
  ['novel', NovelList, SCREENS.NovelDetail, 'novelId', [2, 3, 4, 5]],
])('%s list', (name, List, screen, idProp, remainingIds) => {
  test('opens the tapped work after the works above it were removed', () => {
    const push = jest.fn();
    const render = (ids) => (
      <Provider store={store}>
        <LocalizationContext.Provider value={{ i18n: {}, lang: 'en' }}>
          <List
            navigation={{ push }}
            theme={{ colors: { background: '#000' } }}
            windowWidth={400}
            data={{
              items: getItems(ids),
              loading: false,
              loaded: true,
              refreshing: false,
            }}
          />
        </LocalizationContext.Provider>
      </Provider>
    );
    let tree;
    act(() => {
      tree = renderer.create(render([1, 2, 3, 4, 5]));
    });
    act(() => tree.update(render(remainingIds)));

    const openedIds = remainingIds.map((id) => {
      const row = tree.root.find(
        (node) => node.props[idProp] === id && node.props.onPressItem,
      );
      act(() => row.findAllByType(PXTouchable)[0].props.onPress());
      const [pushedScreen, { items, index }] = push.mock.lastCall;
      expect(pushedScreen).toBe(screen);
      return items[index]?.id;
    });
    expect(openedIds).toEqual(remainingIds);
    act(() => tree.unmount());
  });
});
