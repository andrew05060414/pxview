import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { READING_DIRECTION_TYPES } from '../../src/common/constants';
import { READING_PROGRESS } from '../../src/common/constants/actionTypes';

jest.mock('react-redux', () => {
  const ReactLib = require('react');
  return {
    connect: () => (Comp) => (props) => ReactLib.createElement(Comp, props),
  };
});
jest.mock('react-native-paper', () => {
  const ReactLib = require('react');
  return {
    withTheme: (Comp) => (props) =>
      ReactLib.createElement(Comp, {
        ...props,
        theme: { colors: { background: '#000' } },
      }),
    Button: () => null,
  };
});
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Comp) => Comp,
}));
jest.mock('../../src/components/withWindowWidth', () => (Comp) => Comp);
jest.mock('../../src/components/NovelViewer', () => {
  const ReactLib = require('react');
  return (props) => ReactLib.createElement('NovelViewer', props);
});
jest.mock('../../src/components/PXHeader', () => {
  const ReactLib = require('react');
  return (props) => ReactLib.createElement('PXHeader', props);
});
jest.mock('../../src/components/HeaderTextTitle', () => () => null);
jest.mock('../../src/components/HeaderSettingsButton', () => {
  const ReactLib = require('react');
  return (props) => ReactLib.createElement('HeaderSettingsButton', props);
});
const mockBookmarkPress = jest.fn();
const mockBookmarkLongPress = jest.fn();
jest.mock('../../src/components/BookmarkNovelButton', () => {
  const ReactLib = require('react');
  // Mirrors the real component's `render` prop contract.
  return (props) =>
    ReactLib.createElement(
      'BookmarkNovelButton',
      props,
      typeof props.render === 'function'
        ? props.render({
            item: props.item,
            size: props.size,
            onPress: mockBookmarkPress,
            onLongPress: mockBookmarkLongPress,
            renderButton: () => ReactLib.createElement('BookmarkButtonIcon'),
          })
        : null,
    );
});
jest.mock('react-native-safe-area-context', () => {
  const ReactLib = require('react');
  return { SafeAreaInsetsContext: ReactLib.createContext(null) };
});
jest.mock('../../src/components/Loader', () => {
  const ReactLib = require('react');
  return (props) => ReactLib.createElement('Loader', props);
});
jest.mock('../../src/components/EmptyStateView', () => () => null);
jest.mock('../../src/common/helpers/i18n', () => ({
  getLanguage: () => 'en',
  loadingFailed: 'Failed',
  retry: 'Retry',
}));

const { StyleSheet } = require('react-native');
const { SafeAreaInsetsContext } = require('react-native-safe-area-context');
const NovelReaderModule = require('../../src/screens/Shared/NovelReader');
const NovelReader = NovelReaderModule.default;
const {
  resolveInitialNovelPageIndex,
  FLOATING_BOOKMARK_BOTTOM,
  FLOATING_BOOKMARK_RIGHT,
} = NovelReaderModule;

// Host-only lookup: composite wrappers (Pressable etc.) forward testID too.
const findHostsByTestID = (root, testID) =>
  root.findAll(
    (node) => typeof node.type === 'string' && node.props.testID === testID,
  );

const parseColor = (color) => {
  const match = color.match(/rgba?\(([^)]+)\)/);
  if (match) {
    const [r, g, b, a = '1'] = match[1].split(',').map((v) => v.trim());
    return { r: +r, g: +g, b: +b, a: +a };
  }
  const hex = color.replace('#', '');
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
    a: 1,
  };
};
const blend = (fg, bg) => ({
  r: fg.r * fg.a + bg.r * (1 - fg.a),
  g: fg.g * fg.a + bg.g * (1 - fg.a),
  b: fg.b * fg.a + bg.b * (1 - fg.a),
  a: 1,
});
const luminance = ({ r, g, b }) => {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('NovelReader initial and async page restoration (LTR & RTL)', () => {
  const threePages = [['p0'], ['p1'], ['p2']];

  const renderReader = (props, insets) => {
    let tree;
    const wrap = (element) =>
      insets === undefined ? (
        element
      ) : (
        <SafeAreaInsetsContext.Provider value={insets}>
          {element}
        </SafeAreaInsetsContext.Provider>
      );
    act(() => {
      tree = renderer.create(
        wrap(
          <NovelReader
            novelId={101}
            item={{ id: 101, title: 'Novel' }}
            novelText={{ text: 'abc', loading: false, loaded: true }}
            parsedNovelText={threePages}
            novelSettings={{ fontSize: 16, lineHeight: 1.5 }}
            fetchNovelText={jest.fn()}
            clearNovelText={jest.fn()}
            fetchNovelDetail={jest.fn()}
            openModal={jest.fn()}
            dispatch={jest.fn()}
            i18n={{ retry: 'Retry', loadingFailed: 'Failed' }}
            {...props}
          />,
        ),
      );
    });
    return tree;
  };

  test.each([
    [READING_DIRECTION_TYPES.RIGHT_TO_LEFT, undefined, 2],
    [READING_DIRECTION_TYPES.RIGHT_TO_LEFT, null, 2],
    [READING_DIRECTION_TYPES.RIGHT_TO_LEFT, 2, 2],
    [READING_DIRECTION_TYPES.RIGHT_TO_LEFT, 1, 1],
    [READING_DIRECTION_TYPES.RIGHT_TO_LEFT, 0, 0],
    [READING_DIRECTION_TYPES.LEFT_TO_RIGHT, undefined, 0],
    [READING_DIRECTION_TYPES.LEFT_TO_RIGHT, 0, 0],
    [READING_DIRECTION_TYPES.LEFT_TO_RIGHT, 1, 1],
    [READING_DIRECTION_TYPES.LEFT_TO_RIGHT, 2, 2],
    [READING_DIRECTION_TYPES.RIGHT_TO_LEFT, 99, 2],
    [READING_DIRECTION_TYPES.RIGHT_TO_LEFT, -4, 0],
  ])(
    'restores %s savedPageIndex=%p to index %i in both cached constructor and async componentDidUpdate',
    (direction, savedPageIndex, expectedIndex) => {
      expect(
        resolveInitialNovelPageIndex({
          parsedNovelText: threePages,
          savedPageIndex,
          novelReadingDirection: direction,
        }),
      ).toBe(expectedIndex);

      const cachedTree = renderReader({
        novelReadingDirection: direction,
        savedPageIndex,
        parsedNovelText: threePages,
      });
      expect(cachedTree.root.findByType('NovelViewer').props.index).toBe(
        expectedIndex,
      );

      const asyncTree = renderReader({
        novelReadingDirection: direction,
        savedPageIndex,
        novelText: { loading: true },
        parsedNovelText: null,
      });
      act(() => {
        asyncTree.update(
          <NovelReader
            novelId={101}
            item={{ id: 101, title: 'Novel' }}
            novelText={{ text: 'abc', loading: false, loaded: true }}
            parsedNovelText={threePages}
            novelSettings={{ fontSize: 16, lineHeight: 1.5 }}
            novelReadingDirection={direction}
            savedPageIndex={savedPageIndex}
            fetchNovelText={jest.fn()}
            clearNovelText={jest.fn()}
            fetchNovelDetail={jest.fn()}
            openModal={jest.fn()}
            dispatch={jest.fn()}
            i18n={{ retry: 'Retry', loadingFailed: 'Failed' }}
          />,
        );
      });
      expect(asyncTree.root.findByType('NovelViewer').props.index).toBe(
        expectedIndex,
      );
    },
  );

  test.each([
    [READING_DIRECTION_TYPES.LEFT_TO_RIGHT, '3', 2, 2],
    [READING_DIRECTION_TYPES.LEFT_TO_RIGHT, '99', 2, 2],
    [READING_DIRECTION_TYPES.LEFT_TO_RIGHT, '0', 0, 0],
    [READING_DIRECTION_TYPES.RIGHT_TO_LEFT, '3', 0, 2],
    [READING_DIRECTION_TYPES.RIGHT_TO_LEFT, '99', 0, 2],
    [READING_DIRECTION_TYPES.RIGHT_TO_LEFT, '0', 2, 0],
  ])(
    'following a page link in %s to page %s opens index %i and saves page %i',
    (direction, page, expectedIndex, expectedPage) => {
      const dispatch = jest.fn();
      const tree = renderReader({
        novelReadingDirection: direction,
        savedPageIndex: 1,
        dispatch,
      });
      act(() => {
        tree.root.findByType('NovelViewer').props.onPressPageLink(page);
      });
      expect(tree.root.findByType('NovelViewer').props.index).toBe(
        expectedIndex,
      );
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch).toHaveBeenCalledWith({
        type: READING_PROGRESS.SET,
        payload: { novelId: 101, page: expectedPage },
        meta: { generation: undefined, bookInfo: {
          tenths: Math.floor(1000 * expectedPage / threePages.length),
          completed: false, updatedAt: expect.any(Number),
        } },
      });
    },
  );

  test('ignores a page link without a page number', () => {
    const dispatch = jest.fn();
    const tree = renderReader({ savedPageIndex: 1, dispatch });
    act(() => {
      tree.root.findByType('NovelViewer').props.onPressPageLink(undefined);
    });
    expect(tree.root.findByType('NovelViewer').props.index).toBe(1);
    expect(dispatch).not.toHaveBeenCalled();
  });

  test('refreshes missing embedded image metadata in background on reopen without clearing cached text or blocking with Loader', () => {
    const fetchNovelText = jest.fn();
    const clearNovelText = jest.fn();

    const tree = renderReader({
      novelId: 555,
      novelText: {
        text: 'cached body [uploadedimage:999]',
        embeddedImages: {},
        embeddedImagesIncomplete: true,
        loading: true,
        refreshing: true,
        loaded: true,
      },
      parsedNovelText: [['cached body [uploadedimage:999]']],
      fetchNovelText,
      clearNovelText,
    });

    expect(clearNovelText).not.toHaveBeenCalled();
    expect(fetchNovelText).toHaveBeenCalledWith(555, true);
    expect(tree.root.findAllByType('Loader')).toHaveLength(0);
    expect(tree.root.findAllByType('NovelViewer')).toHaveLength(1);
  });

  test('renders BookmarkNovelButton in bottom-right synced with header visibility instead of headerRight', () => {
    const tree = renderReader({
      novelId: 777,
      novelItem: { id: 777, title: 'Novel', is_bookmarked: false },
    });

    // Initially header and floating bookmark are both hidden
    expect(tree.root.findAllByType('PXHeader')).toHaveLength(0);
    expect(
      tree.root.findAllByProps({ testID: 'novel-reader-floating-bookmark' }),
    ).toHaveLength(0);

    // Tapping toggles header + bottom-right bookmark on together
    const viewer = tree.root.findByType('NovelViewer');
    act(() => {
      viewer.props.onToggleHeader();
    });

    const header = tree.root.findByType('PXHeader');
    let headerRightTree;
    act(() => {
      headerRightTree = renderer.create(header.props.headerRight);
    });
    expect(
      headerRightTree.root.findAllByType('HeaderSettingsButton'),
    ).toHaveLength(1);
    expect(
      headerRightTree.root.findAllByType('BookmarkNovelButton'),
    ).toHaveLength(0);

    const [floating] = findHostsByTestID(
      tree.root,
      'novel-reader-floating-bookmark',
    );
    expect(floating.props.pointerEvents).toBe('box-none');
    expect(StyleSheet.flatten(floating.props.style)).toMatchObject({
      position: 'absolute',
      right: FLOATING_BOOKMARK_RIGHT,
      bottom: FLOATING_BOOKMARK_BOTTOM,
    });
    const bookmarkButtons = floating.findAllByType('BookmarkNovelButton');
    expect(bookmarkButtons).toHaveLength(1);
    expect(bookmarkButtons[0].props.item).toEqual({
      id: 777,
      title: 'Novel',
      is_bookmarked: false,
    });

    // Tapping again hides both together (unmounted => cannot be mis-tapped)
    act(() => {
      viewer.props.onToggleHeader();
    });
    expect(tree.root.findAllByType('PXHeader')).toHaveLength(0);
    expect(
      tree.root.findAllByProps({ testID: 'novel-reader-floating-bookmark' }),
    ).toHaveLength(0);
  });

  const showHeader = (tree) => {
    act(() => {
      tree.root.findByType('NovelViewer').props.onToggleHeader();
    });
  };

  test('floating bookmark sits above the percent pill and clears safe-area insets (edge-to-edge nav bar / landscape notch)', () => {
    const tree = renderReader(
      { novelItem: { id: 1, is_bookmarked: false } },
      { top: 0, left: 0, bottom: 34, right: 44 },
    );
    showHeader(tree);
    const [floating] = findHostsByTestID(
      tree.root,
      'novel-reader-floating-bookmark',
    );
    const style = StyleSheet.flatten(floating.props.style);
    expect(style.bottom).toBe(FLOATING_BOOKMARK_BOTTOM + 34);
    expect(style.right).toBe(FLOATING_BOOKMARK_RIGHT + 44);

    // PercentPill: bottom 24, ~24px tall (5+~14+5) => top edge ~48.
    const [button] = findHostsByTestID(
      tree.root,
      'novel-reader-floating-bookmark-button',
    );
    expect(FLOATING_BOOKMARK_BOTTOM).toBeGreaterThanOrEqual(24 + 24 + 8);
    // Right edge clears the custom scroll indicator thumb (right 3, width 4).
    expect(FLOATING_BOOKMARK_RIGHT).toBeGreaterThan(3 + 4);
    const buttonStyle = StyleSheet.flatten(button.props.style);
    expect(buttonStyle.width).toBe(48);
    expect(buttonStyle.height).toBe(48);
  });

  test('floating bookmark falls back to base offsets when no SafeAreaProvider is mounted', () => {
    const tree = renderReader({ novelItem: { id: 1, is_bookmarked: false } });
    showHeader(tree);
    const [floating] = findHostsByTestID(
      tree.root,
      'novel-reader-floating-bookmark',
    );
    const style = StyleSheet.flatten(floating.props.style);
    expect(style.bottom).toBe(FLOATING_BOOKMARK_BOTTOM);
    expect(style.right).toBe(FLOATING_BOOKMARK_RIGHT);
  });

  test.each([
    ['light', '#f6f6f6'],
    ['dark', '#121212'],
  ])(
    'floating bookmark disc keeps >=3:1 contrast for grey and red hearts on the %s reading background',
    (_name, readerBackground) => {
      const tree = renderReader({ novelItem: { id: 1, is_bookmarked: false } });
      showHeader(tree);
      const [button] = findHostsByTestID(
        tree.root,
        'novel-reader-floating-bookmark-button',
      );
      const buttonStyle = StyleSheet.flatten(button.props.style);
      const disc = blend(
        parseColor(buttonStyle.backgroundColor),
        parseColor(readerBackground),
      );
      // Icon colours hard-coded in BookmarkButton (unbookmarked / bookmarked).
      expect(contrast(parseColor('rgb(210,212,216)'), disc)).toBeGreaterThan(3);
      expect(contrast(parseColor('rgb(255,102,102)'), disc)).toBeGreaterThan(3);
      expect(buttonStyle.borderWidth).toBeGreaterThan(0);
    },
  );

  test('floating bookmark is one labelled, pressable 48px target with state and pressed feedback', () => {
    mockBookmarkPress.mockClear();
    mockBookmarkLongPress.mockClear();
    const tree = renderReader({
      novelItem: { id: 1, is_bookmarked: false },
      i18n: { likeAdd: 'Like', likeRemove: 'Unlike' },
    });
    showHeader(tree);
    const pressable = tree.root.find(
      (node) =>
        typeof node.type !== 'string' &&
        node.props.testID === 'novel-reader-floating-bookmark-button',
    );
    expect(pressable.props.accessibilityRole).toBe('button');
    expect(pressable.props.accessibilityLabel).toBe('Like');
    expect(pressable.props.accessibilityState).toEqual({ selected: false });
    const icons = pressable.findAllByType('BookmarkButtonIcon');
    expect(icons).toHaveLength(1);
    // Inner icon touchable must not steal taps from the 48px disc.
    expect(icons[0].parent.props.pointerEvents).toBe('none');

    const pressedStyle = StyleSheet.flatten(
      pressable.props.style({ pressed: true }),
    );
    const idleStyle = StyleSheet.flatten(
      pressable.props.style({ pressed: false }),
    );
    expect(pressedStyle.opacity).toBeLessThan(1);
    expect(idleStyle.opacity).toBeUndefined();

    act(() => {
      pressable.props.onPress();
      pressable.props.onLongPress();
    });
    expect(mockBookmarkPress).toHaveBeenCalledTimes(1);
    expect(mockBookmarkLongPress).toHaveBeenCalledTimes(1);

    const bookmarkedTree = renderReader({
      novelItem: { id: 1, is_bookmarked: true },
      i18n: { likeAdd: 'Like', likeRemove: 'Unlike' },
    });
    showHeader(bookmarkedTree);
    const bookmarkedPressable = bookmarkedTree.root.find(
      (node) =>
        typeof node.type !== 'string' &&
        node.props.testID === 'novel-reader-floating-bookmark-button',
    );
    expect(bookmarkedPressable.props.accessibilityLabel).toBe('Unlike');
    expect(bookmarkedPressable.props.accessibilityState).toEqual({
      selected: true,
    });
  });

  test.each([
    [
      'loading',
      { novelText: { loading: true }, parsedNovelText: null },
      'Loader',
    ],
    [
      'error/empty',
      {
        novelText: { text: 'abc', loading: false, loaded: true },
        parsedNovelText: [],
      },
      null,
    ],
  ])(
    'shows the header but no floating bookmark in %s state',
    (_name, props, expectedType) => {
      const tree = renderReader({
        novelItem: { id: 1, is_bookmarked: false },
        ...props,
      });
      expect(tree.root.findAllByType('PXHeader')).toHaveLength(1);
      if (expectedType) {
        expect(tree.root.findAllByType(expectedType)).toHaveLength(1);
      }
      expect(tree.root.findAllByType('NovelViewer')).toHaveLength(0);
      expect(
        tree.root.findAllByProps({ testID: 'novel-reader-floating-bookmark' }),
      ).toHaveLength(0);
    },
  );
});
