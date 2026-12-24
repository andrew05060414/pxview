import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import rootReducer from '../../src/common/reducers';
import FollowingUserNewWorks from '../../src/screens/NewWorks/FollowingUserNewWorks';

let mockFocused = true;
const mockListeners = new Set();
const mockIllustScroll = jest.fn();
const mockNovelScroll = jest.fn();
const mockTabs = {
  getState: () => ({ type: 'tab' }),
  addListener: (_name, listener) => {
    mockListeners.add(listener);
    return () => mockListeners.delete(listener);
  },
};
const mockNavigation = {
  getState: () => ({ type: 'stack' }),
  getParent: () => mockTabs,
  isFocused: () => mockFocused,
};

jest.mock('../../src/common/helpers/liquidGlass', () => true);
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useNavigationState: (selector) => selector({ key: 'latest' }),
}));
jest.mock('react-native-offline', () => ({ reducer: (state = {}) => state }));
jest.mock('../../src/common/helpers/i18n', () => ({ getLanguage: () => 'en' }));
jest.mock('react-native-paper', () => {
  const React = require('react');
  return {
    withTheme: (Component) => (props) =>
      React.createElement(Component, { ...props, theme: { dark: false } }),
    Button: 'Button',
  };
});
jest.mock('../../src/components/Localization', () => {
  const React = require('react');
  return {
    connectLocalization: (Component) => (props) =>
      React.createElement(Component, {
        ...props,
        i18n: { illustManga: 'Art', novel: 'Novel' },
      }),
  };
});
jest.mock('../../src/components/Pills', () => 'Pills');
jest.mock('../../src/components/HeaderFilterButton', () => 'HeaderFilterButton');
jest.mock('../../src/components/VisibilityFilterModal', () => 'VisibilityFilterModal');
jest.mock('../../src/components/EmptyStateView', () => 'EmptyStateView');

// Simulate a lazy pager that keeps scenes mounted once visited.
jest.mock('../../src/components/PXTabView', () => {
  const React = require('react');
  return ({ navigationState, renderScene, renderTabBar, onIndexChange }) => {
    const visited = React.useRef(new Set());
    visited.current.add(navigationState.index);
    return React.createElement(
      'RetainedPager',
      { onIndexChange },
      renderTabBar(),
      navigationState.routes.map((route, index) =>
        visited.current.has(index)
          ? React.createElement(React.Fragment, { key: route.key }, renderScene({ route }))
          : null,
      ),
    );
  };
});

function mockList(name, getScroll) {
  const React = require('react');
  return React.forwardRef((props, ref) => {
    const scrollToOffset = getScroll();
    React.useImperativeHandle(ref, () => ({ scrollToOffset }), [scrollToOffset]);
    return React.createElement(name, props);
  });
}
jest.mock('../../src/components/IllustList', () => mockList('IllustList', () => mockIllustScroll));
jest.mock('../../src/components/NovelList', () => mockList('NovelList', () => mockNovelScroll));

it('only scrolls the selected retained Latest list on a native tab reselect', () => {
  mockFocused = true;
  mockListeners.clear();
  const store = createStore(rootReducer);
  const render = (active) => (
    <Provider store={store}>
      <FollowingUserNewWorks active={active} navigation={mockNavigation} />
    </Provider>
  );
  let tree;
  const emitAndCheck = (illust, novel) => {
    mockIllustScroll.mockClear();
    mockNovelScroll.mockClear();
    act(() => {
      mockListeners.forEach((listener) =>
        listener({ data: { behavior: { scrollToTop: true } } }),
      );
    });
    expect(mockIllustScroll).toHaveBeenCalledTimes(illust);
    expect(mockNovelScroll).toHaveBeenCalledTimes(novel);
    if (illust) expect(mockIllustScroll).toHaveBeenCalledWith({ offset: 0, animated: true });
    if (novel) expect(mockNovelScroll).toHaveBeenCalledWith({ offset: 0, animated: true });
  };
  const pressPill = (index) => act(() => tree.root.findByType('Pills').props.onPressItem(index));
  const swipe = (index) => act(() => tree.root.findByType('RetainedPager').props.onIndexChange(index));
  try {
    act(() => { tree = renderer.create(render(true)); });
    emitAndCheck(1, 0);
    pressPill(1);
    expect(tree.root.findAllByType('IllustList')).toHaveLength(1);
    expect(tree.root.findAllByType('NovelList')).toHaveLength(1);
    expect(mockListeners.size).toBe(2);
    emitAndCheck(0, 1);
    swipe(0);
    emitAndCheck(1, 0);
    act(() => tree.update(render(false)));
    emitAndCheck(0, 0);
    swipe(1);
    emitAndCheck(0, 0);
    mockFocused = false;
    act(() => tree.update(render(true)));
    emitAndCheck(0, 0);
    mockFocused = true;
    emitAndCheck(0, 1);
  } finally {
    if (tree) act(() => tree.unmount());
  }
  expect(mockListeners.size).toBe(0);
});
