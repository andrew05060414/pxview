import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Provider } from 'react-redux';
import { applyMiddleware, createStore } from 'redux';
import { StyleSheet, View } from 'react-native';
import { TabView } from 'react-native-tab-view';
import rootReducer from '../../src/common/reducers';
import {
  TRENDING_ILLUST_TAGS,
  TRENDING_NOVEL_TAGS,
  RECOMMENDED_USERS,
} from '../../src/common/constants/actionTypes';
import { setSettings } from '../../src/common/actions/trendingSearchSettings';
import {
  FloatingBar,
  TopInsetView,
} from '../../src/components/FloatingTop';
import Trending from '../../src/screens/Trending/Trending';

let mockFocused = true;
const mockScrollRefs = new Set();

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useIsFocused: () => mockFocused,
}));
jest.mock('react-native-paper', () => ({
  useTheme: () => ({ colors: { background: '#ffffff' } }),
}));
jest.mock('../../src/common/helpers/liquidGlass', () => true);
jest.mock('react-native-offline', () => ({ reducer: (state = {}) => state }));
jest.mock('../../src/common/helpers/i18n', () => ({ getLanguage: () => 'en' }));
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Component) => (props) => (
    <Component {...props} i18n={{ illustManga: 'Art', novel: 'Novel', user: 'User' }} />
  ),
}));
jest.mock('react-navigation-backhandler', () => ({
  AndroidBackHandler: 'AndroidBackHandler',
}));
jest.mock('../../src/components/PXSearchBar', () => 'PXSearchBar');
jest.mock('../../src/components/Pills', () => 'Pills');
jest.mock('../../src/containers/Search', () => 'Search');
jest.mock('../../src/components/SearchHistory', () => 'SearchHistory');
jest.mock('../../src/common/hooks/useScrollToTop', () => (ref) => {
  const { useEffect } = require('react');
  useEffect(() => {
    mockScrollRefs.add(ref);
    return () => mockScrollRefs.delete(ref);
  }, [ref]);
});

// Retain every previously visited route, like a lazy native pager. Inactive
// routes stay mounted, so replacing this with direct scene mounting would miss
// the regression.
jest.mock('react-native-tab-view', () => {
  const React = require('react');
  const TabView = ({ navigationState, renderScene }) => {
    const visited = React.useRef(new Set());
    visited.current.add(navigationState.index);
    return navigationState.routes.map((route, index) =>
      visited.current.has(index) ? (
        <React.Fragment key={route.key}>{renderScene({ route })}</React.Fragment>
      ) : null,
    );
  };
  return { TabView };
});

function mockList(name) {
  const React = require('react');
  return React.forwardRef((props, ref) => {
    React.useImperativeHandle(ref, () => ({ name }), []);
    return React.createElement(name, props);
  });
}

jest.mock('../../src/components/TagList', () => mockList('TagList'));
jest.mock('../../src/components/SimpleTagList', () => mockList('SimpleTagList'));
jest.mock('../../src/components/UserList', () => mockList('UserList'));
jest.mock('../../src/components/SimpleUserList', () => mockList('SimpleUserList'));

describe('Trending retained scenes', () => {
  let store;
  let requests;
  let tree;

  const activeScrollTargets = () =>
    [...mockScrollRefs].filter((ref) => ref.current).map((ref) => ref.current.name);

  const requestsFor = (type) => requests.filter((action) => action.type === type);
  const failure = (type) => act(() => store.dispatch({ type: type.FAILURE }));
  const success = (type, nextUrl = null) =>
    act(() =>
      store.dispatch({
        type: type.SUCCESS,
        payload: { entities: {}, items: [], timestamp: 1, nextUrl },
      }),
    );
  const select = (index) => {
    act(() => tree.root.findByType(TabView).props.onIndexChange(index));
  };

  const render = () => (
    <Provider store={store}>
      <Trending navigation={{ push: jest.fn() }} />
    </Provider>
  );

  beforeEach(() => {
    mockFocused = true;
    mockScrollRefs.clear();
    requests = [];
    const capture = () => (next) => (action) => {
      requests.push(action);
      return next(action);
    };
    store = createStore(rootReducer, applyMiddleware(capture));
    store.dispatch(setSettings({
      isShowIllustImage: true,
      isShowNovelImage: false,
      isShowRecommendedUserWork: true,
      isShowTrendingIllustTag: true,
      isShowTrendingNovelTag: true,
      isShowRecommendedUser: true,
    }));
    act(() => {
      tree = renderer.create(render());
    });
  });

  afterEach(() => {
    if (tree) act(() => tree.unmount());
  });

  it('retries failed routes when revisited without retrying on failure or while loading', () => {
    const art = TRENDING_ILLUST_TAGS;
    const novel = TRENDING_NOVEL_TAGS;
    const user = RECOMMENDED_USERS;
    expect(requestsFor(art.REQUEST)).toHaveLength(1);
    failure(art);
    expect(requestsFor(art.REQUEST)).toHaveLength(1);

    select(1);
    expect(requestsFor(novel.REQUEST)).toHaveLength(1);
    failure(novel);
    select(2);
    expect(requestsFor(user.REQUEST)).toHaveLength(1);
    failure(user);
    select(0);
    expect(requestsFor(art.REQUEST)).toHaveLength(2);
    select(1);
    expect(requestsFor(novel.REQUEST)).toHaveLength(2);
    select(0);
    expect(requestsFor(art.REQUEST)).toHaveLength(2);
    success(art);
    select(2);
    expect(requestsFor(user.REQUEST)).toHaveLength(2);
    success(user, 'https://example.invalid/next?offset=30');
    expect(tree.root.findByType('UserList').props.loadMoreItems).toEqual(expect.any(Function));
    select(0);
    expect(requestsFor(art.REQUEST)).toHaveLength(2);
    expect(tree.root.findByType('UserList').props.loadMoreItems).toBeUndefined();
    expect(activeScrollTargets()).toEqual(['TagList']);
    select(2);
    expect(activeScrollTargets()).toEqual(['UserList']);
    expect(requestsFor(user.REQUEST)).toHaveLength(2);
    act(() => tree.root.findByType('UserList').props.loadMoreItems());
    expect(requestsFor(user.REQUEST)).toHaveLength(3);
  });

  it('suppresses hidden scroll and retries after search and screen focus return', () => {
    const art = TRENDING_ILLUST_TAGS;
    failure(art);
    act(() => tree.root.findByType('PXSearchBar').props.onFocus());
    expect(activeScrollTargets()).toEqual([]);
    expect(requestsFor(art.REQUEST)).toHaveLength(1);
    act(() => tree.root.findByType('Search').props.onChangePill(1));
    expect(requestsFor(TRENDING_NOVEL_TAGS.REQUEST)).toHaveLength(0);
    act(() => tree.root.findByType('PXSearchBar').props.onPressBackButton());
    expect(requestsFor(TRENDING_NOVEL_TAGS.REQUEST)).toHaveLength(1);
    expect(activeScrollTargets()).toEqual(['SimpleTagList']);
    failure(TRENDING_NOVEL_TAGS);
    mockFocused = false;
    act(() => tree.update(render()));
    expect(activeScrollTargets()).toEqual([]);
    mockFocused = true;
    act(() => tree.update(render()));
    expect(requestsFor(TRENDING_NOVEL_TAGS.REQUEST)).toHaveLength(2);
    expect(activeScrollTargets()).toEqual(['SimpleTagList']);
    success(TRENDING_NOVEL_TAGS);
    act(() => tree.root.findByType('SimpleTagList').props.onRefresh());
    expect(requestsFor(TRENDING_NOVEL_TAGS.REQUEST)).toHaveLength(3);
    failure(TRENDING_NOVEL_TAGS);
    expect(requestsFor(TRENDING_NOVEL_TAGS.REQUEST)).toHaveLength(3);
  });

  it('places all history fallbacks below the floating top inset', () => {
    act(() => store.dispatch(setSettings({
      isShowTrendingIllustTag: false,
      isShowTrendingNovelTag: false,
      isShowRecommendedUser: false,
    })));
    select(1);
    select(2);
    act(() => tree.root.findByType(FloatingBar).props.onChangeHeight(88));
    expect(tree.root.findAllByType('SearchHistory')).toHaveLength(3);
    const wrappers = tree.root.findAllByType(TopInsetView);
    expect(wrappers).toHaveLength(3);
    wrappers.forEach((wrapper) => {
      const view = wrapper.findByType(View);
      expect(StyleSheet.flatten(view.props.style).paddingTop).toBe(88);
    });
  });
});
