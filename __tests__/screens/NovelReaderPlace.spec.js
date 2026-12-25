// Leaving a novel and opening it again shows the text where the reader stopped.
// These specs run the real reader, viewer, list and reducers on a simulated
// device, which lays out the rendered text, scrolls and sends the native events.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import {
  AppState,
  Dimensions,
  FlatList,
  Platform,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { applyMiddleware, combineReducers, createStore } from 'redux';
import { Provider } from 'react-redux';
import novelSettings from '../../src/common/reducers/novelSettings';
import novelText from '../../src/common/reducers/novelText';
import readingProgress from '../../src/common/reducers/readingProgress';
import readingProgressInfo from '../../src/common/reducers/readingProgressInfo';
import { bookProgress } from '../../src/common/helpers/bookProgress';
import readingSettings from '../../src/common/reducers/readingSettings';
import {
  fetchNovelTextFailure,
  fetchNovelTextSuccess,
} from '../../src/common/actions/novelText';
import { READING_DIRECTION_TYPES } from '../../src/common/constants';
import {
  NOVEL_SETTINGS,
  READING_PROGRESS,
} from '../../src/common/constants/actionTypes';
import NovelReader from '../../src/screens/Shared/NovelReader';
import NovelViewer, {
  RESTORE_TIME_LIMIT,
} from '../../src/components/NovelViewer';

jest.mock('../../src/common/helpers/apiClient', () => ({
  __esModule: true,
  default: { illustDetail: () => Promise.resolve({}) },
}));
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Comp) => (props) => <Comp {...props} i18n={{}} />,
}));
jest.mock('../../src/components/PXImage', () => 'PXImage');
jest.mock('../../src/components/PXHeader', () => 'PXHeader');
jest.mock('../../src/components/HeaderTextTitle', () => 'HeaderTextTitle');
jest.mock('../../src/components/HeaderSettingsButton', () => () => null);
jest.mock('../../src/components/BookmarkNovelButton', () => () => null);
jest.mock('../../src/components/Loader', () => 'Loader');

const { LEFT_TO_RIGHT, RIGHT_TO_LEFT } = READING_DIRECTION_TYPES;
const NOVEL_ID = 101;
const FRAME = 16;
const WINDOW = { width: 360, height: 700, scale: 3, fontScale: 1 };

// --- Device ---

const isHost = (type) => (node) => node.type === type;

const textOf = (node) =>
  node.children
    .map((child) => (typeof child === 'string' ? child : textOf(child)))
    .join('');

class Device {
  imageHeights = {};
  lists = new Map();
  isLayoutBlocked = false;
  // For how many frames the UI thread still mounts blocks. Commands and newer
  // layouts wait, but JS goes on.
  busyFrames = 0;
  // The scroll view that only tells when the commands sent before it have run,
  // and the time from which on they have.
  replies = [];
  repliesFrom = 0;
  // Events that JS had no time for yet.
  events = [];
  isJsBusy = false;
  now = 0;

  constructor(tree) {
    this.tree = tree;
  }

  getPages() {
    return this.tree.root.findAll(
      (node) =>
        node.instance && typeof node.instance.getScrollable === 'function',
    );
  }

  getList(page) {
    const { instance } = page.findByType(ScrollView);
    if (!this.lists.has(instance)) {
      this.lists.set(instance, {
        scrollY: 0,
        contentHeight: 0,
        containerHeight: 0,
        rows: [],
        sent: new Map(),
        commands: [],
        pendingY: null,
        stuckY: null,
        lastEventAt: -Infinity,
      });
    }
    return this.lists.get(instance);
  }

  getRowHeight(row) {
    const { item, style } = row.props;
    if (!item) {
      // A spacer of the list, which can be negative for a moment, or its footer.
      return Math.max(0, (StyleSheet.flatten(style) || {}).height || 0);
    }
    if (item.type === 'image') {
      return this.imageHeights[item.imageId] || 240;
    }
    const isText = isHost('Text');
    return row
      .findAll((node) => isText(node), { deep: false })
      .reduce((total, node) => {
        const { fontSize, lineHeight } = StyleSheet.flatten(node.props.style);
        const width = Dimensions.get('window').width - 20;
        const lineLength = Math.floor(width / fontSize);
        const lineCount = textOf(node)
          .split('\n')
          .reduce(
            (count, line) =>
              count + Math.max(1, Math.ceil(line.length / lineLength)),
            0,
          );
        return total + lineCount * lineHeight;
      }, 0);
  }

  measure(page) {
    const host = page.findByType('RCTScrollView');
    const [content] = host.findAll(
      (node) => node.type === 'View' && node.parent.parent === host,
    );
    let y = 10;
    const rows = content.children.map((row) => {
      const height = this.getRowHeight(row);
      const result = { index: row.props.index, y, height, row };
      y += height;
      return result;
    });
    return { rows, contentHeight: y + 36 };
  }

  sendLayout(page, list, { rows, contentHeight }) {
    const host = page.findByType('RCTScrollView');
    const send = (key, layout, handler) => {
      const last = list.sent.get(key);
      if (!last || last.y !== layout.y || last.height !== layout.height) {
        list.sent.set(key, layout);
        handler({ nativeEvent: { layout: { x: 0, width: 340, ...layout } } });
      }
    };
    const { height } = Dimensions.get('window');
    send('container', { y: 0, height }, host.props.onLayout);
    const mounted = new Set(['container', 'content']);
    rows.forEach(({ index, y, height: rowHeight, row }) => {
      if (index === undefined) {
        return;
      }
      mounted.add(row.props.cellKey);
      const [cell] = row.findAll(
        (node) => node.type === 'View' && node.props.onLayout,
        { deep: false },
      );
      send(row.props.cellKey, { y, height: rowHeight }, cell.props.onLayout);
    });
    send('content', { y: 0, height: contentHeight }, () =>
      host.props.onContentSizeChange(340, contentHeight),
    );
    Array.from(list.sent.keys())
      .filter((key) => !mounted.has(key))
      .forEach((key) => list.sent.delete(key));
  }

  getEvent(list) {
    return {
      timeStamp: this.now,
      nativeEvent: {
        contentOffset: { x: 0, y: list.scrollY },
        contentSize: { width: 340, height: list.contentHeight },
        layoutMeasurement: { width: 360, height: list.containerHeight },
        zoomScale: 1,
      },
    };
  }

  // As in EventQueue.cpp of React Native: a scroll event takes the place of the
  // last event of the same view if that was one too, and so gets ahead of the
  // events that other views sent in between.
  emit(view, props, name, event) {
    const last = this.events.filter((other) => other.view === view).pop();
    if (name === 'onScroll' && last && last.name === name) {
      last.event = event;
    } else {
      this.events.push({ view, props, name, event });
    }
    if (!this.isJsBusy) {
      this.deliver();
    }
  }

  deliver() {
    this.events
      .splice(0)
      .forEach(({ props, name, event }) => props[name](event));
  }

  // Runs the oldest scrolls of the view that only tells when they have run.
  reply(count) {
    this.replies.splice(0, count).forEach(({ view, y: offset }) => {
      const { height } = StyleSheet.flatten(view.props.children.props.style);
      const y = Math.min(offset, height - 1);
      const event = { nativeEvent: { contentOffset: { x: 0, y } } };
      this.emit(view, view.props, 'onScroll', event);
      if (Platform.OS === 'ios') {
        const props = { onMomentumScrollEnd: () => {}, ...view.props };
        this.emit(view, props, 'onMomentumScrollEnd', event);
      }
    });
  }

  scrollNative(page, list, y, isCommand = false) {
    const max = Math.max(0, list.contentHeight - list.containerHeight);
    const scrollY = Math.min(Math.max(y, 0), max);
    if (Math.abs(scrollY - list.scrollY) < 0.01) {
      return;
    }
    list.scrollY = scrollY;
    const { props } = page.findByType('RCTScrollView');
    if (Platform.OS === 'ios' && isCommand) {
      this.emit(list, props, 'onScroll', this.getEvent(list));
      this.emit(list, props, 'onMomentumScrollEnd', this.getEvent(list));
      return;
    }
    // Android and iOS leave out events that follow another one closely.
    if (this.now - list.lastEventAt > props.scrollEventThrottle) {
      list.lastEventAt = this.now;
      this.emit(list, props, 'onScroll', this.getEvent(list));
    }
  }

  runCommands(page) {
    const list = this.getList(page);
    list.commands.splice(0).forEach((y) => {
      list.stuckY = null;
      if (Platform.OS === 'android' && !list.contentHeight) {
        list.pendingY = y;
      } else {
        this.scrollNative(page, list, y, true);
      }
    });
  }

  mount(page, layout) {
    const list = this.getList(page);
    list.rows = layout.rows;
    list.contentHeight = layout.contentHeight;
    const { height } = Dimensions.get('window');
    if (list.stuckY !== null && list.containerHeight !== height) {
      // Android lays the list out before its content. So a command that came
      // before the content waits until the list gets another size.
      list.pendingY = list.stuckY;
      list.stuckY = null;
    }
    list.containerHeight = height;
    // Limits the offset to a content that became shorter.
    this.scrollNative(page, list, list.pendingY || list.scrollY);
    list.pendingY = null;
  }

  async drawPages() {
    const pages = this.getPages();
    const layouts = pages.map((page) => this.measure(page));
    const sendLayouts = () =>
      pages.forEach((page, i) =>
        this.sendLayout(page, this.getList(page), layouts[i]),
      );
    const mountPages = () =>
      pages.forEach((page, i) => this.mount(page, layouts[i]));
    const runCommands = () => {
      pages.forEach((page) => this.runCommands(page));
      if (this.now >= this.repliesFrom) {
        this.reply(this.replies.length);
      }
    };
    // On Android JS can answer a layout before it is mounted, and the commands
    // of the answer then run first.
    let steps =
      Platform.OS === 'android'
        ? [sendLayouts, runCommands, mountPages]
        : [mountPages, sendLayouts, runCommands];
    if (this.busyFrames) {
      this.busyFrames -= 1;
      steps = [sendLayouts];
    }
    for (let i = 0; i < steps.length; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await act(async () => steps[i]());
    }
  }

  async frame() {
    this.now += FRAME;
    if (!this.isLayoutBlocked) {
      await this.drawPages();
    }
    await act(async () => {
      jest.advanceTimersByTime(FRAME);
    });
  }

  // What the reader sees at the top edge of the shown page, null while the text
  // is hidden.
  getPlace() {
    if (!this.tree.root.findAllByType(NovelViewer).length) {
      return null;
    }
    const { index } = this.tree.root.findByType(NovelViewer).props;
    const page = this.getPages().find(
      ({ props }) => props.sceneIndex === index,
    );
    const { style } = page.findByType(FlatList).props;
    if (StyleSheet.flatten(style).opacity === 0) {
      return null;
    }
    const { rows, scrollY } = this.getList(page);
    const row = rows.find(
      ({ y, height }) => scrollY < y + height && height > 0,
    );
    if (!row) {
      return null;
    }
    return {
      page: index,
      block: row.index,
      offset: Math.max(0, (scrollY - row.y) / row.height),
      height: row.height,
    };
  }
}

ScrollView.prototype.scrollTo = function scrollTo({ y }) {
  const { device } = current;
  const list = device.lists.get(this);
  if (list) {
    list.commands.push(y);
  } else {
    device.replies.push({ view: this, y });
  }
};

// --- App ---

const current = {};
const openTrees = [];

const makeStore = ({
  text,
  direction = LEFT_TO_RIGHT,
  progress = {},
  isTextLoaded = true,
}) => {
  const saves = [];
  const store = createStore(
    combineReducers({
      novelSettings,
      novelText,
      readingProgress,
      readingProgressInfo,
      readingSettings,
      entities: (state = { novels: { [NOVEL_ID]: { id: NOVEL_ID } } }) => state,
    }),
    {
      novelSettings: { fontSize: 16, lineHeight: 1.5 },
      novelText: isTextLoaded ? { [NOVEL_ID]: { loaded: true, text } } : {},
      readingProgress: progress,
      readingSettings: { novelReadingDirection: direction },
    },
    applyMiddleware(() => (next) => (action) => {
      if (action.type === READING_PROGRESS.SET) {
        saves.push(action.payload);
      }
      return next(action);
    }),
  );
  return { ...store, saves };
};

const getSaved = (store) => store.getState().readingProgress[NOVEL_ID];

const openReader = (store) => {
  let tree;
  act(() => {
    tree = renderer.create(
      <Provider store={store}>
        <NovelReader novelId={NOVEL_ID} />
      </Provider>,
    );
  });
  const device = new Device(tree);
  current.device = device;
  openTrees.push(tree);
  const shown = [];

  const run = async (ms) => {
    const end = device.now + ms;
    while (device.now < end) {
      // eslint-disable-next-line no-await-in-loop
      await device.frame();
      const place = device.getPlace();
      if (place) {
        shown.push(place);
      }
    }
  };
  const getPage = () => {
    const { index } = tree.root.findByType(NovelViewer).props;
    return device.getPages().find(({ props }) => props.sceneIndex === index);
  };
  const send = (page, name) =>
    act(async () => {
      page
        .findByType('RCTScrollView')
        .props[name](device.getEvent(device.getList(page)));
    });
  const move = async (page, dy, steps = 5) => {
    for (let step = 0; step < steps; step += 1) {
      // eslint-disable-next-line no-await-in-loop
      await act(async () => {
        const list = device.getList(page);
        device.scrollNative(page, list, list.scrollY + dy / steps);
      });
      // eslint-disable-next-line no-await-in-loop
      await device.frame();
    }
  };

  return {
    tree,
    device,
    shown,
    run,
    getPage,
    getPlace: () => device.getPlace(),
    isLoading: () => tree.root.findAllByType('Loader').length > 0,
    isIndicatorShown: () =>
      tree.root.findAll(
        (node) =>
          node.type === 'View' &&
          node.props.testID === 'novel-scroll-indicator',
      ).length > 0,
    getMountedBlockCount: () =>
      getPage().findAll((node) => node.props.item !== undefined, {
        deep: false,
      }).length,
    beginDrag: () => send(getPage(), 'onScrollBeginDrag'),
    move: (dy, steps) => move(getPage(), dy, steps),
    endDrag: () => send(getPage(), 'onScrollEndDrag'),
    drag: async (dy) => {
      const page = getPage();
      await send(page, 'onScrollBeginDrag');
      await move(page, dy);
      await send(page, 'onScrollEndDrag');
    },
    fling: async (dy) => {
      const page = getPage();
      await send(page, 'onScrollBeginDrag');
      await move(page, dy / 4);
      await send(page, 'onScrollEndDrag');
      await send(page, 'onMomentumScrollBegin');
      await move(page, (dy * 3) / 4, 20);
      await send(page, 'onMomentumScrollEnd');
    },
    // iOS sends no drag and no momentum for this, and tells only half a second
    // after the list stopped what it was. A command stops it halfway.
    tapStatusBar: async (stopAt = 0) => {
      const page = getPage();
      await move(page, stopAt - device.getList(page).scrollY, 20);
      await run(stopAt ? 0 : 500);
      await send(page, 'onScrollToTop');
    },
    tap: () =>
      act(async () => {
        const touch = { nativeEvent: { pageX: 100, pageY: 300 } };
        // The loader covers the text while it is there.
        const [loader] = tree.root.findAllByType('Loader');
        const target = loader
          ? loader.parent
          : getPage().findByType('RCTScrollView');
        target.props.onTouchStart(touch);
        target.props.onTouchEnd(touch);
      }),
    swipeTo: (index) =>
      act(async () => {
        tree.root.findByType(NovelViewer).props.onIndexChange(index);
      }),
    close: () => act(async () => tree.unmount()),
  };
};

const setSettings = (store, settings) =>
  act(async () => {
    store.dispatch({ type: NOVEL_SETTINGS.SET, payload: settings });
  });

const setWindow = (size) =>
  act(async () => {
    Dimensions.set({ window: { ...WINDOW, ...size }, screen: WINDOW });
  });

const emitAppState = (state) =>
  act(async () => {
    AppState.addEventListener.mock.calls
      .filter(([event]) => event === 'change')
      .forEach(([, listener]) => listener(state));
  });

// What a restart leaves: the state on disk, without the text.
const restart = (store, text) =>
  makeStore({
    text,
    direction: store.getState().readingSettings.novelReadingDirection,
    progress: JSON.parse(JSON.stringify(store.getState().readingProgress)),
    isTextLoaded: false,
  });

const loadText = (store, text) =>
  act(async () => {
    store.dispatch(fetchNovelTextSuccess(text, NOVEL_ID));
  });

// --- Texts ---

const makeText = (length, name = '') => {
  const lines = [];
  for (let total = 0; total < length; ) {
    const line = `${name}${lines.length}`.padEnd(
      lines.length % 3 ? 60 : 15,
      '文',
    );
    lines.push(line);
    total += line.length + 1;
  }
  return lines.join('\n');
};

const LONG_PAGE = makeText(20000);
const pagesOf = (...names) =>
  names.map((name) => makeText(9000, name)).join('[newpage]');

// A few pixels are the difference between two neighbouring blocks at most.
const getDistance = (a, b) => {
  if (a.block === b.block) {
    return Math.abs(a.offset - b.offset) * b.height;
  }
  const [upper, lower] = a.block < b.block ? [a, b] : [b, a];
  return lower.block - upper.block > 1
    ? Infinity
    : (1 - upper.offset) * upper.height + lower.offset * lower.height;
};

const expectSamePlace = (place, expected) => {
  expect(place.page).toBe(expected.page);
  expect(getDistance(place, expected)).toBeLessThanOrEqual(3);
};

const expectSaved = (store, place) => {
  const { page, block = 0, offset = 0 } = getSaved(store);
  expectSamePlace({ page, block, offset, height: place.height }, place);
};

beforeEach(() => {
  jest.useFakeTimers();
  // The list tells there that a test let much time pass between two scrolls.
  jest.spyOn(console, 'log').mockImplementation(() => {});
  AppState.addEventListener.mockClear();
  Dimensions.set({ window: WINDOW, screen: WINDOW });
});

afterEach(() => {
  act(() => openTrees.splice(0).forEach((tree) => tree.unmount()));
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe.each(['android', 'ios'])('place in a novel on %s', (os) => {
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', os);
  });

  // Reads on for a while in a novel that is opened for the first time.
  const readOn = async (store, dy = 5000) => {
    const reader = openReader(store);
    await reader.run(300);
    await reader.fling(dy / 2);
    await reader.drag(dy / 2);
    await reader.run(300);
    return reader;
  };

  test('is shown again after closing the novel, at once', async () => {
    const store = makeStore({ text: LONG_PAGE });
    const reader = await readOn(store);
    const place = reader.getPlace();
    expect(place.block).toBeGreaterThan(1);
    await reader.close();

    const reopened = openReader(store);
    expect(reopened.isLoading()).toBe(true);
    await reopened.run(3000);
    expect(reopened.isLoading()).toBe(false);
    expect(reopened.shown.length).toBeGreaterThan(150);
    reopened.shown.forEach((shown) => expectSamePlace(shown, place));
    expect(reopened.isIndicatorShown()).toBe(false);
    await reopened.close();
    // Once for the fling and once for the drag.
    expect(store.saves).toHaveLength(2);
  });

  test('is shown again after a restart, when the text is loaded', async () => {
    const store = makeStore({ text: LONG_PAGE });
    const reader = await readOn(store);
    const place = reader.getPlace();
    await reader.close();

    const restarted = restart(store, LONG_PAGE);
    const reopened = openReader(restarted);
    await reopened.run(500);
    expect(reopened.isLoading()).toBe(true);
    await loadText(restarted, LONG_PAGE);
    expect(reopened.isLoading()).toBe(true);
    await reopened.run(2000);
    expect(reopened.shown.length).toBeGreaterThan(100);
    reopened.shown.forEach((shown) => expectSamePlace(shown, place));
    expect(restarted.saves).toHaveLength(0);
    // The text goes on in both directions from here.
    await reopened.drag(-900);
    await reopened.run(300);
    expect(getSaved(restarted)).not.toEqual(getSaved(store));
    await reopened.drag(900);
    await reopened.run(300);
    expectSamePlace(reopened.getPlace(), place);
    await reopened.close();
  });

  test('is saved when the reader leaves while the text moves', async () => {
    const store = makeStore({ text: LONG_PAGE });
    const reader = openReader(store);
    await reader.run(300);
    await reader.beginDrag();
    await reader.move(3000);
    await reader.run(100);
    await reader.move(20, 1);
    expect(store.saves).toHaveLength(0);
    const place = reader.getPlace();
    await reader.close();
    expect(store.saves).toHaveLength(1);
    expectSaved(store, place);
  });

  test('is saved when the app leaves the screen', async () => {
    const store = makeStore({ text: LONG_PAGE });
    const reader = openReader(store);
    await reader.run(300);
    await emitAppState('background');
    expect(store.saves).toHaveLength(0);
    await emitAppState('active');
    await reader.beginDrag();
    await reader.move(3000);
    await reader.run(100);
    await reader.move(20, 1);
    await emitAppState('inactive');
    expect(store.saves).toHaveLength(1);
    expectSaved(store, reader.getPlace());
    await emitAppState('background');
    expect(store.saves).toHaveLength(1);
    await reader.close();
  });

  test('is saved once per scroll, and not at all without one', async () => {
    const store = makeStore({ text: LONG_PAGE });
    const reader = openReader(store);
    await reader.run(1000);
    await reader.tap();
    await reader.run(300);
    expect(store.saves).toHaveLength(0);
    await reader.fling(4000);
    expect(store.saves).toHaveLength(1);
    expectSaved(store, reader.getPlace());
    await reader.run(1000);
    await reader.drag(500);
    expect(store.saves).toHaveLength(1);
    await reader.run(1000);
    expect(store.saves).toHaveLength(2);
    expectSaved(store, reader.getPlace());
    // Back to where it was.
    await reader.drag(300);
    await reader.drag(-300);
    await reader.run(1000);
    await reader.close();
    expect(store.saves).toHaveLength(2);
  });

  test('is the same text after the font size was changed elsewhere', async () => {
    const store = makeStore({ text: LONG_PAGE });
    const reader = await readOn(store);
    const place = reader.getPlace();
    await reader.close();

    await setSettings(store, { fontSize: 26, lineHeight: 2 });
    const reopened = openReader(store);
    await reopened.run(2000);
    expect(reopened.shown[0].height).toBeGreaterThan(place.height * 1.5);
    reopened.shown.forEach((shown) => {
      expect(shown.block).toBe(place.block);
      expect(shown.offset).toBeCloseTo(place.offset, 2);
    });
    await reopened.close();
  });

  test.each([
    ['larger text', () => ({ fontSize: 24, lineHeight: 1.8 }), null],
    ['smaller text', () => ({ fontSize: 10, lineHeight: 1.2 }), null],
    ['unfolding', null, { width: 700, height: 740 }],
    ['rotation', null, { width: 700, height: 360 }],
  ])(
    'stays at the top edge while reading: %s, and back',
    async (_name, settings, size) => {
      const store = makeStore({ text: LONG_PAGE });
      const reader = await readOn(store, 14000);
      const place = reader.getPlace();
      const { saves } = store;
      expect(saves).toHaveLength(2);
      await reader.tap();
      await (settings ? setSettings(store, settings()) : setWindow(size));
      await reader.run(1000);
      const changed = reader.getPlace();
      expect(changed.height).not.toBe(place.height);
      expect(changed.block).toBe(place.block);
      expect(changed.offset).toBeCloseTo(place.offset, 2);

      await (settings
        ? setSettings(store, { fontSize: 16, lineHeight: 1.5 })
        : setWindow({}));
      await reader.run(1000);
      expectSamePlace(reader.getPlace(), place);
      await reader.close();
      expect(saves).toHaveLength(2);
    },
  );

  // The list keeps the old heights of the blocks that it no longer renders.
  test.each([
    ['larger text', {}, { fontSize: 18 }, null],
    ['more space between the lines', {}, { lineHeight: 2 }, null],
    ['folding', { width: 700, height: 740 }, null, {}],
  ])(
    'stays at the top edge far down in a novel: %s',
    async (_name, startSize, settings, size) => {
      await setWindow(startSize);
      const progress = { [NOVEL_ID]: { page: 0, block: 25, offset: 0.4 } };
      const store = makeStore({ text: makeText(60000), progress });
      await setSettings(store, { fontSize: 14, lineHeight: 1.2 });
      const reader = openReader(store);
      await reader.run(2000);
      // Heights of the blocks behind the place are known too.
      await reader.fling(6000);
      await reader.fling(-6000);
      await reader.run(1000);
      const place = reader.getPlace();
      expect(place.block).toBeGreaterThan(20);
      const { length } = store.saves;
      reader.shown.length = 0;

      await (settings ? setSettings(store, settings) : setWindow(size));
      await reader.run(2000);
      expect(reader.shown.length).toBeGreaterThan(100);
      reader.shown.forEach((shown) => {
        expect(shown.block).toBe(place.block);
        expect(shown.offset).toBeCloseTo(place.offset, 2);
      });
      expect(reader.isIndicatorShown()).toBe(false);
      await reader.close();
      expect(store.saves).toHaveLength(length);
    },
  );

  test('stays at the top edge when the window changes in a scroll', async () => {
    const store = makeStore({ text: LONG_PAGE });
    const reader = openReader(store);
    await reader.run(300);
    await reader.beginDrag();
    await reader.move(4000);
    await reader.run(100);
    await reader.move(20, 1);
    const place = reader.getPlace();
    // The finger is off the text then, and its last events never come.
    await setWindow({ width: 700, height: 740 });
    await reader.run(1000);
    expect(reader.getPlace().block).toBe(place.block);
    expect(reader.getPlace().offset).toBeCloseTo(place.offset, 2);
    expectSaved(store, reader.getPlace());
    await reader.drag(500);
    await reader.run(300);
    expect(reader.getPlace()).not.toEqual(place);
    expectSaved(store, reader.getPlace());
    await reader.close();
  });

  test('does not move when a picture above it gets its size late', async () => {
    const text = `${makeText(4000)}[uploadedimage:1]${makeText(
      4000,
    )}[uploadedimage:2]${makeText(9000)}`;
    const store = makeStore({ text });
    const reader = await readOn(store, 8000);
    const place = reader.getPlace();
    await reader.close();

    const reopened = openReader(store);
    reopened.device.imageHeights = { 1: 20, 2: 20 };
    await reopened.run(200);
    expectSamePlace(reopened.getPlace(), place);
    reopened.device.imageHeights = { 1: 20, 2: 900 };
    await reopened.run(200);
    expectSamePlace(reopened.getPlace(), place);
    reopened.device.imageHeights = { 1: 700, 2: 900 };
    await reopened.run(1000);
    expectSamePlace(reopened.getPlace(), place);
    // A tap is no reason to let go of it.
    await reopened.tap();
    reopened.device.imageHeights = { 1: 700, 2: 100 };
    await reopened.run(1000);
    expectSamePlace(reopened.getPlace(), place);
    expect(reopened.isIndicatorShown()).toBe(false);

    // The finger decides from here on, then the new place is kept.
    await reopened.drag(700);
    expect(reopened.isIndicatorShown()).toBe(true);
    await reopened.run(300);
    const next = reopened.getPlace();
    expect(next).not.toEqual(place);
    reopened.device.imageHeights = { 1: 700, 2: 500 };
    await reopened.run(1000);
    expectSamePlace(reopened.getPlace(), next);
    await reopened.close();
    expectSaved(store, next);
  });

  test.each([
    [6, 14, 30000],
    [10, 12, 90000],
    [10, 13, 38000],
  ])(
    'does not move when %i pictures get their size at once, at block %i',
    async (count, block, length) => {
      const ids = Array.from({ length: count }, (_, i) => i + 1);
      const text = `${ids
        .map((id) => `[uploadedimage:${id}]`)
        .join('')}${makeText(length)}`;
      const progress = { [NOVEL_ID]: { page: 0, block, offset: 0.4 } };
      const store = makeStore({ text, progress });
      await setSettings(store, { fontSize: 10, lineHeight: 1.2 });
      const reader = openReader(store);
      const setHeights = (height) => {
        reader.device.imageHeights = Object.fromEntries(
          ids.map((id) => [id, height]),
        );
      };
      setHeights(17);
      await reader.run(2000);
      const place = reader.getPlace();
      expect(place.block).toBe(block);
      setHeights(450);
      await reader.run(2000);
      expect(reader.isLoading()).toBe(false);
      expectSamePlace(reader.getPlace(), place);
      await reader.close();
      expect(store.saves).toEqual([]);
    },
  );

  test('close to the end is as far down as the text goes', async () => {
    const store = makeStore({ text: LONG_PAGE });
    const reader = openReader(store);
    await reader.run(300);
    for (let i = 0; i < 12; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await reader.fling(4000);
      // eslint-disable-next-line no-await-in-loop
      await reader.run(300);
    }
    const place = reader.getPlace();
    expect(place.block).toBe(reader.getPage().props.blocks.length - 1);
    await reader.close();

    const reopened = openReader(store);
    await reopened.run(1000);
    reopened.shown.forEach((shown) => expectSamePlace(shown, place));
    await reopened.close();

    // More of the end fits on the screen now, so its last line stays there.
    await setSettings(store, { fontSize: 10 });
    const smaller = openReader(store);
    await smaller.run(1000);
    const list = smaller.device.getList(smaller.getPage());
    expect(smaller.isLoading()).toBe(false);
    expect(list.scrollY).toBeCloseTo(list.contentHeight - 700, 0);
    await smaller.close();
    const { length } = store.saves;

    await setSettings(store, { fontSize: 16 });
    const larger = openReader(store);
    await larger.run(1000);
    expectSamePlace(larger.getPlace(), place);
    await larger.close();
    expect(store.saves).toHaveLength(length);
  });

  test('of a shortened novel is the nearest text that is left', async () => {
    const store = makeStore({
      text: makeText(6000),
      progress: { [NOVEL_ID]: { page: 0, block: 40, offset: 0.4 } },
    });
    const reader = openReader(store);
    await reader.run(1000);
    expect(reader.isLoading()).toBe(false);
    const list = reader.device.getList(reader.getPage());
    expect(list.scrollY).toBeCloseTo(list.contentHeight - 700, 0);
    await reader.close();

    const fewerPages = makeStore({
      text: pagesOf('一', '二'),
      progress: { [NOVEL_ID]: { page: 5, block: 4, offset: 0.4 } },
    });
    const other = openReader(fewerPages);
    await other.run(1000);
    expect(other.getPlace()).toMatchObject({ page: 1, block: 0, offset: 0 });
    await other.close();
    expect([...store.saves, ...fewerPages.saves]).toEqual([]);
  });

  test('is not lost when the reader leaves before it is shown', async () => {
    const progress = { [NOVEL_ID]: { page: 0, block: 4, offset: 0.4 } };
    const store = makeStore({ text: LONG_PAGE, progress, isTextLoaded: false });
    const waiting = openReader(store);
    await waiting.run(100);
    await emitAppState('background');
    await waiting.close();

    const failed = openReader(store);
    await act(async () => {
      store.dispatch(fetchNovelTextFailure(NOVEL_ID));
    });
    await failed.run(100);
    await failed.close();

    await loadText(store, LONG_PAGE);
    const unmeasured = openReader(store);
    await unmeasured.close();
    const unplaced = openReader(store);
    unplaced.device.isLayoutBlocked = true;
    await unplaced.run(100);
    await emitAppState('background');
    expect(unplaced.isLoading()).toBe(true);
    await unplaced.close();

    expect(store.saves).toEqual([]);
    expect(store.getState().readingProgress).toEqual(progress);
    const reopened = openReader(store);
    await reopened.run(1000);
    expect(reopened.shown[0].block).toBe(4);
    expect(reopened.shown[0].offset).toBeCloseTo(0.4, 2);
    await reopened.close();
  });

  test('that is never measured does not hide the text for good', async () => {
    const progress = { [NOVEL_ID]: { page: 0, block: 4, offset: 0.4 } };
    const store = makeStore({ text: LONG_PAGE, progress });
    const reader = openReader(store);
    reader.device.isLayoutBlocked = true;
    await reader.run(RESTORE_TIME_LIMIT - 100);
    expect(reader.isLoading()).toBe(true);
    await reader.run(200);
    expect(reader.isLoading()).toBe(false);
    await emitAppState('background');
    expect(store.saves).toEqual([]);

    reader.device.isLayoutBlocked = false;
    await reader.run(1000);
    expect(reader.getPlace().block).toBe(4);
    await reader.close();
    expect(store.saves).toEqual([]);
  });

  // The list is told several times until it tells that it is there.
  test.each([
    ['at once', 64, false],
    ['at once', 0, false],
    ['after a touch', 64, true],
    ['after a touch', 0, true],
  ])(
    'stays saved when an earlier command arrives %s and ends at %i',
    async (_name, y, isTouched) => {
      const place = { page: 0, block: 0, offset: 0.2 };
      const store = makeStore({
        text: makeText(800),
        progress: { [NOVEL_ID]: place },
      });
      const reader = openReader(store);
      const { device } = reader;
      device.repliesFrom = Infinity;
      // Long enough for several tries.
      device.busyFrames = 20;
      await reader.run(1000);
      expect(reader.getPlace().offset).toBeCloseTo(0.2, 2);
      expect(device.replies.length).toBeGreaterThan(0);
      if (isTouched) {
        await reader.drag(100);
        await reader.run(300);
        expectSaved(store, reader.getPlace());
      }
      const saved = getSaved(store);
      const page = reader.getPage();
      await act(async () =>
        device.scrollNative(page, device.getList(page), y, true),
      );
      await reader.run(300);
      expect(device.getList(page).scrollY).toBe(y);
      await emitAppState('background');
      expect(getSaved(store)).toEqual(saved);
      await reader.close();
      expect(getSaved(store)).toEqual(saved);
    },
  );

  // The answer that no older command is left can come during the first gesture.
  test.each([
    ['a drag', 'one command', 'drag', 300, 0],
    ['a fling', 'one command', 'fling', 400, 0],
    // The UI thread is still busy with the text, so JS tries again.
    ['a drag', 'several commands', 'drag', 300, 20],
    ['a fling', 'several commands', 'fling', 400, 20],
  ])(
    'is replaced by %s of less than a screen right after %s led to it',
    async (_name, _commands, gesture, distance, busyFrames) => {
      const store = makeStore({
        text: LONG_PAGE,
        progress: { [NOVEL_ID]: { page: 0, block: 8, offset: 0.4 } },
      });
      const reader = openReader(store);
      const { device } = reader;
      device.repliesFrom = Infinity;
      device.busyFrames = busyFrames;
      await reader.run(1000);
      const { scrollY } = device.getList(reader.getPage());
      expect(reader.getPlace().block).toBe(8);
      device.repliesFrom = device.now + 2 * FRAME;
      await reader[gesture](distance);
      await reader.run(300);
      expect(device.replies).toHaveLength(0);
      expect(device.getList(reader.getPage()).scrollY).toBeCloseTo(
        scrollY + distance,
        1,
      );
      expect(store.saves).toHaveLength(1);
      expectSaved(store, reader.getPlace());
      await reader.close();
    },
  );

  test('is not replaced by a late command to the old one during the next drag', async () => {
    const store = makeStore({
      text: LONG_PAGE,
      progress: { [NOVEL_ID]: { page: 0, block: 8, offset: 0.4 } },
    });
    const reader = openReader(store);
    const { device } = reader;
    device.repliesFrom = Infinity;
    device.busyFrames = 20;
    await reader.run(1000);
    const list = device.getList(reader.getPage());
    const { scrollY } = list;
    await reader.drag(300);
    await reader.run(300);
    expect(store.saves).toHaveLength(1);
    const saved = getSaved(store);

    await reader.beginDrag();
    await reader.move(-8);
    await act(async () =>
      device.scrollNative(reader.getPage(), list, scrollY, true),
    );
    device.repliesFrom = 0;
    await reader.move(-8);
    await reader.endDrag();
    await reader.run(300);
    await emitAppState('background');
    expect(device.replies).toHaveLength(0);
    expect(list.scrollY).toBeCloseTo(scrollY - 8, 1);
    expect(getSaved(store)).toEqual(saved);
    await reader.close();
  });

  test('is not replaced by a command that a mouse wheel got ahead of', async () => {
    const store = makeStore({
      text: `[uploadedimage:1]${LONG_PAGE}`,
      progress: { [NOVEL_ID]: { page: 0, block: 4, offset: 0.4 } },
    });
    const reader = openReader(store);
    const { device } = reader;
    device.imageHeights = { 1: 20 };
    await reader.run(1000);
    const page = reader.getPage();
    const list = device.getList(page);
    const scrollNative = device.scrollNative.bind(device);
    const commands = [];
    device.repliesFrom = Infinity;
    device.scrollNative = (...args) =>
      args[3] ? commands.push(args[2]) : scrollNative(...args);
    device.imageHeights = { 1: 200 };
    for (let i = 0; i < 4 && !commands.length; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await reader.run(FRAME);
    }
    expect(commands).toHaveLength(1);
    const [y] = commands;
    await act(async () => scrollNative(page, list, y));
    device.scrollNative = scrollNative;
    await reader.run(300);
    await reader.drag(300);
    await reader.run(300);
    expect(store.saves).toHaveLength(1);
    const saved = getSaved(store);
    await act(async () => scrollNative(page, list, y, true));
    await reader.run(300);
    await emitAppState('background');
    expect(list.scrollY).toBeCloseTo(y, 1);
    expect(getSaved(store)).toEqual(saved);
    await reader.close();
  });

  describe('that the list was told to scroll to in vain', () => {
    const progress = { [NOVEL_ID]: { page: 0, block: 25, offset: 0.4 } };
    const SHOWN = RESTORE_TIME_LIMIT + 100;
    const GIVEN_UP = RESTORE_TIME_LIMIT * 2 + 1000;

    // The text is shown at the top of the page, after `ms` of vain commands.
    const openInVain = async (
      ms = GIVEN_UP,
      { text = makeText(60000), place = progress[NOVEL_ID] } = {},
    ) => {
      const store = makeStore({ text, progress: { [NOVEL_ID]: place } });
      const reader = openReader(store);
      const { device } = reader;
      const scrollNative = device.scrollNative.bind(device);
      const commands = [];
      // runLateCommand() runs one that was sent before the reader took over.
      device.repliesFrom = ms + 2000;
      // Android runs a command that came before the content later on.
      device.scrollNative = (page, list, y, isCommand) =>
        isCommand || list.pendingY
          ? commands.push(y)
          : scrollNative(page, list, y);
      await reader.run(ms);
      expect(commands.length).toBeGreaterThan(40);
      expect(reader.isLoading()).toBe(false);
      expect(reader.getPlace()).toMatchObject({ block: 0, offset: 0 });
      const lastCommandY = commands[commands.length - 1];
      return {
        store,
        reader,
        obeyFromNowOn: () => {
          device.scrollNative = scrollNative;
        },
        lastCommandY,
        runLateCommand: (y = lastCommandY) =>
          act(async () => {
            const page = reader.getPage();
            scrollNative(page, device.getList(page), y, true);
          }),
      };
    };

    const touchText = async (reader) => {
      await reader.drag(8);
      await reader.run(300);
      await reader.drag(300);
      await reader.run(300);
    };

    const expectOpenedAtPlace = async (reader) => {
      reader.shown.length = 0;
      await reader.run(2000);
      expect(reader.shown.length).toBeGreaterThan(50);
      reader.shown.forEach(({ block, offset }) => {
        expect(block).toBe(25);
        expect(offset).toBeCloseTo(0.4, 2);
      });
    };

    test.each([
      ['while it still tries', SHOWN],
      ['after the last try', GIVEN_UP],
    ])('stays saved when the text is touched %s', async (_name, ms) => {
      const { store, reader } = await openInVain(ms);
      await touchText(reader);
      await emitAppState('background');
      await reader.close();
      expect(store.saves).toEqual([]);
      const reopened = openReader(store);
      await expectOpenedAtPlace(reopened);
      await reopened.close();
    });

    test.each([true, false])(
      'uses a late target measurement despite one missing downstream row (native ack: %s)',
      async (acknowledge) => {
        const store = makeStore({ text: makeText(60000), progress });
        const reader = openReader(store);
        const page = reader.getPage().instance;
        const reportLayout = page.handleBlockLayout;
        let target;
        let allowTarget = false;
        jest.spyOn(page, 'handleBlockLayout').mockImplementation((index, layout) => {
          if (index === 25 && !allowTarget) target = layout;
          else if (index !== 30) reportLayout(index, layout);
        });
        const device = reader.device;
        const scroll = device.scrollNative.bind(device);
        const commands = [];
        device.scrollNative = (view, list, y, command) => {
          if (command) commands.push(y);
          if (!command || acknowledge) scroll(view, list, y, command);
        };
        await reader.run(SHOWN);
        expect(reader.isLoading()).toBe(false);
        expect(target.height).toBeGreaterThan(0);
        expect(commands).toHaveLength(0);
        allowTarget = true;
        await act(async () => reportLayout(25, target));
        await reader.run(GIVEN_UP);
        expect(commands.length).toBeGreaterThan(0);
        expect(page.isAnchorReached).toBe(acknowledge);
        if (acknowledge) {
          expect(reader.getPlace().block).toBe(25);
        } else {
          const count = commands.length;
          await act(async () => reportLayout(25, target));
          await reader.run(1000);
          expect(commands).toHaveLength(count);
          expect(reader.getPlace().block).toBe(0);
        }
        await reader.close();
        expect(store.saves).toEqual([]);
      },
    );

    test('stays saved when its block was never measured', async () => {
      const store = makeStore({ text: makeText(60000), progress });
      const reader = openReader(store);
      const { instance } = reader.getPage();
      const { handleBlockLayout } = instance;
      jest
        .spyOn(instance, 'handleBlockLayout')
        .mockImplementation((index, layout) => {
          if (index !== 25) {
            handleBlockLayout(index, layout);
          }
        });
      await reader.run(SHOWN);
      expect(reader.getPlace()).toMatchObject({ block: 0, offset: 0 });
      await touchText(reader);
      await reader.close();
      expect(store.saves).toEqual([]);
    });

    test('is looked for again when the text size changes', async () => {
      const { store, reader, obeyFromNowOn } = await openInVain();
      await touchText(reader);
      obeyFromNowOn();
      await setSettings(store, { fontSize: 20 });
      await expectOpenedAtPlace(reader);
      await reader.close();
      expect(store.saves).toEqual([]);
    });

    test.each(['short drags', 'a fling'])(
      'is replaced once the reader reads on by %s, but not by a late command',
      async (kind) => {
        const { store, reader, runLateCommand } = await openInVain();
        if (kind === 'a fling') {
          await reader.fling(1200);
        } else {
          for (let i = 0; i < 10; i += 1) {
            // eslint-disable-next-line no-await-in-loop
            await reader.drag(120);
            // eslint-disable-next-line no-await-in-loop
            await reader.run(200);
          }
        }
        await reader.run(300);
        const place = reader.getPlace();
        expect(place.block).toBeLessThan(5);
        expectSaved(store, place);
        // Back up by less than a screen is saved too then.
        await reader.drag(-200);
        await reader.run(300);
        const next = reader.getPlace();
        expect(next).not.toEqual(place);
        expectSaved(store, next);
        const { length } = store.saves;

        await runLateCommand();
        await reader.run(300);
        expect(reader.getPlace().block).toBe(25);
        await emitAppState('background');
        await reader.close();
        expect(store.saves).toHaveLength(length);
      },
    );

    test('stays saved when a late command moves the text under the finger', async () => {
      const { store, reader, runLateCommand } = await openInVain(SHOWN);
      await reader.beginDrag();
      await reader.move(8);
      // Android limits it to the content that was there when it was sent.
      await runLateCommand(9000);
      await reader.move(100);
      await emitAppState('background');
      await reader.run(300);
      expect(reader.getPlace().block).toBeGreaterThan(2);
      expect(store.saves).toEqual([]);
      // The reader reads on from there.
      await reader.fling(1200);
      await reader.run(300);
      expect(store.saves).toHaveLength(1);
      expectSaved(store, reader.getPlace());
      await reader.close();
    });

    test('is reached after all when a late command gets through', async () => {
      const { store, reader, runLateCommand, obeyFromNowOn } =
        await openInVain();
      obeyFromNowOn();
      await runLateCommand(9000);
      await reader.run(100);
      await expectOpenedAtPlace(reader);
      expect(store.saves).toEqual([]);
      // From here on every scroll counts.
      await reader.drag(40);
      await reader.run(300);
      expect(store.saves).toHaveLength(1);
      expectSaved(store, reader.getPlace());
      await reader.close();
    });

    test('is reached by one more try when all others have run', async () => {
      const { store, reader, obeyFromNowOn } = await openInVain();
      const { device } = reader;
      const list = device.getList(reader.getPage());
      // Android still keeps one of them.
      list.stuckY = os === 'android' ? 9000 : null;
      obeyFromNowOn();
      await reader.run(2100);
      await expectOpenedAtPlace(reader);
      const { scrollY } = list;
      await setWindow({ height: WINDOW.height - 50 });
      await reader.run(300);
      expect(list.scrollY).toBeCloseTo(scrollY, 1);
      await reader.close();
      expect(store.saves).toEqual([]);
    });

    test.each(['the window gets taller', 'a picture above gets its size'])(
      'is looked for again after the last try when %s',
      async (kind) => {
        const { store, reader, obeyFromNowOn } = await openInVain(GIVEN_UP, {
          text: `[pixivimage:1]\n${makeText(60000)}`,
        });
        obeyFromNowOn();
        if (kind === 'the window gets taller') {
          await setWindow({ height: 800 });
        } else {
          reader.device.imageHeights['1'] = 500;
        }
        await reader.run(3000);
        const { block, offset } = reader.getPlace();
        expect(block).toBe(25);
        expect(offset).toBeCloseTo(0.4, 2);
        await reader.close();
        expect(store.saves).toEqual([]);
      },
    );

    // Pages that are shorter than two screens, by how far they can scroll.
    const openShortPage = async (length, offset, [min, max]) => {
      const opened = await openInVain(GIVEN_UP, {
        text: makeText(length),
        place: { page: 0, block: 0, offset },
      });
      const list = opened.reader.device.getList(opened.reader.getPage());
      const scrollable = list.contentHeight - list.containerHeight;
      expect(scrollable).toBeGreaterThan(min);
      expect(scrollable).toBeLessThan(max);
      return { ...opened, list, scrollable };
    };

    test.each(['native reply', 'reverse drag'])(
      'distinguishes a sub-screen %s at the old target',
      async (kind) => {
        const { store, reader, list, scrollable, lastCommandY, runLateCommand } =
          await openShortPage(800, 0.1, [100, WINDOW.height]);
        await reader.drag(scrollable);
        await reader.run(300);
        const chosen = reader.getPlace();
        const separation = list.scrollY - lastCommandY;
        expect(separation).toBeGreaterThan(2);
        expect(separation).toBeLessThan(list.containerHeight);
        expectSaved(store, chosen);
        const saves = store.saves.length;
        if (kind === 'native reply') {
          await runLateCommand();
          await reader.run(300);
          expect(list.scrollY).toBeCloseTo(lastCommandY, 1);
          await emitAppState('background');
          await reader.close();
          expect(store.saves).toHaveLength(saves);
          expectSaved(store, chosen);
        } else {
          await reader.drag(lastCommandY - list.scrollY);
          await reader.run(300);
          expect(store.saves.length).toBeGreaterThan(saves);
          expectSaved(store, reader.getPlace());
          await reader.close();
        }
      },
    );

    // Native limits a command to the height that the content had at that time.
    test.each([64, 0])(
      'is not replaced by a late command that ends at %i instead',
      async (y) => {
        const { store, reader, list, runLateCommand } = await openShortPage(
          800,
          0.1,
          [100, WINDOW.height],
        );
        await reader.drag(200);
        await reader.run(300);
        const chosen = reader.getPlace();
        expectSaved(store, chosen);
        const saves = store.saves.length;
        await runLateCommand(y);
        await reader.run(300);
        expect(list.scrollY).toBe(y);
        await emitAppState('background');
        expect(store.saves).toHaveLength(saves);
        expectSaved(store, chosen);
        // All commands have run by then, so this is the reader.
        await reader.run(2000);
        await reader.drag(240);
        await reader.run(300);
        expectSaved(store, reader.getPlace());
        await reader.close();
      },
    );

    test('is not replaced by a touch after late commands, one of them unreported', async () => {
      const { store, reader, list, runLateCommand } = await openShortPage(
        800,
        0.1,
        [100, WINDOW.height],
      );
      await reader.drag(8);
      await reader.run(300);
      // Android leaves out the event of the second one.
      await runLateCommand(10);
      await runLateCommand(200);
      await reader.run(300);
      expect(list.scrollY).toBe(200);
      await reader.drag(8);
      await reader.run(300);
      await emitAppState('background');
      await reader.close();
      expect(store.saves).toEqual([]);
    });

    if (os === 'ios') {
      test('is not replaced when a late command stops the way to the top', async () => {
        const { store, reader, runLateCommand } = await openShortPage(
          800,
          0.1,
          [100, WINDOW.height],
        );
        await reader.drag(300);
        await reader.run(300);
        const chosen = reader.getPlace();
        expectSaved(store, chosen);
        await reader.tapStatusBar(156);
        await runLateCommand(150);
        await reader.run(300);
        await emitAppState('background');
        await reader.close();
        expect(store.saves).toHaveLength(1);
        expectSaved(store, chosen);
      });

      test.each([
        ['at once', 800, 0, null],
        ['later on', 800, 3000, null],
        ['after a late command', 800, 0, 64],
        ['at once', 60000, 0, null],
        ['later on', 60000, 3000, null],
      ])(
        'is replaced by the top after a tap on the status bar %s (%i characters)',
        async (_name, length, delay, lateY) => {
          const { store, reader, runLateCommand } = await openInVain(GIVEN_UP, {
            text: makeText(length),
            place: { page: 0, block: 0, offset: 0.1 },
          });
          for (let i = 0; i < 10; i += 1) {
            // eslint-disable-next-line no-await-in-loop
            await reader.drag(400);
          }
          await reader.run(300);
          expectSaved(store, reader.getPlace());
          expect(getSaved(store).offset).toBeGreaterThan(0);
          await reader.run(delay);
          if (lateY) {
            await runLateCommand(lateY);
            await reader.run(300);
          }
          await reader.tapStatusBar();
          await reader.run(300);
          expect(reader.getPlace()).toMatchObject({ block: 0, offset: 0 });
          expectSaved(store, reader.getPlace());
          await reader.close();
        },
      );
    }

    describe('and the reader chose another one', () => {
      // Replies only come when a test lets them.
      const openAndChoose = async () => {
        const opened = await openShortPage(800, 0.1, [100, WINDOW.height]);
        const { store, reader, runLateCommand } = opened;
        const { device } = reader;
        device.repliesFrom = Infinity;
        const choose = async () => {
          await reader.drag(400);
          await reader.run(300);
          expectSaved(store, reader.getPlace());
        };
        await choose();
        return {
          ...opened,
          device,
          choose,
          // The list is mounted again, and does not get to the place either.
          chooseAgain: async (fontSize) => {
            await setSettings(store, { fontSize });
            await reader.run(300);
            await choose();
          },
          reply: (count) => act(async () => device.reply(count)),
          replyToAll: () =>
            act(async () => {
              while (device.replies.length) {
                device.reply(1);
              }
            }),
          expectKept: async (y = 64) => {
            const saves = store.saves.length;
            const saved = getSaved(store);
            await runLateCommand(y);
            await reader.run(300);
            expect(device.getList(reader.getPage()).scrollY).toBe(y);
            await emitAppState('background');
            expect(store.saves).toHaveLength(saves);
            expect(getSaved(store)).toEqual(saved);
          },
          // Without a finger, as with a mouse wheel.
          expectScrollSaved: async () => {
            await reader.move(400, 1);
            await reader.run(300);
            const saves = store.saves.length;
            await reader.move(-60, 1);
            await reader.run(300);
            expect(store.saves).toHaveLength(saves + 1);
            expectSaved(store, reader.getPlace());
          },
        };
      };

      test('a reply that got ahead of a late command does not count', async () => {
        const { store, reader, device, chooseAgain, runLateCommand, ...rest } =
          await openAndChoose();
        await chooseAgain(17);
        const saves = store.saves.length;
        const saved = getSaved(store);
        await rest.reply(device.replies.length - 2);
        device.isJsBusy = true;
        await rest.reply(1);
        await runLateCommand(64);
        await rest.reply(1);
        device.isJsBusy = false;
        // On Android the second reply took the place of the first one. iOS also
        // sends the end of a momentum, which keeps them apart.
        expect(device.events.map(({ name }) => name)).toEqual(
          os === 'android'
            ? ['onScroll', 'onScroll']
            : Array(3).fill(['onScroll', 'onMomentumScrollEnd']).flat(),
        );
        await act(async () => device.deliver());
        await reader.run(300);
        await emitAppState('background');
        expect(store.saves).toHaveLength(saves);
        expect(getSaved(store)).toEqual(saved);
        await rest.replyToAll();
        await rest.expectScrollSaved();
        await reader.close();
      });

      // Android runs all commands before it mounts anything, and those that need
      // the layout only after that. So the reply can come first.
      test('a command that waited for the layout is late as well', async () => {
        const { reader, reply, replyToAll, expectKept, expectScrollSaved } =
          await openAndChoose();
        await reply(1);
        await expectKept();
        await replyToAll();
        await expectScrollSaved();
        await reader.close();
      });

      test('the replies for an earlier list do not count for this one', async () => {
        const { reader, chooseAgain, reply, ...rest } = await openAndChoose();
        await reply(1);
        await chooseAgain(17);
        await reply(2);
        await rest.expectKept();
        await rest.replyToAll();
        await rest.expectScrollSaved();
        await reader.close();
      });

      test('a very old reply does not count', async () => {
        const { reader, device, chooseAgain, reply, expectKept } =
          await openAndChoose();
        for (let i = 0; i < 10; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await chooseAgain(i % 2 ? 16 : 17);
        }
        const count = device.replies.length - 1;
        expect(count).toBeGreaterThanOrEqual(10);
        for (let i = 0; i < count; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await reply(1);
          // eslint-disable-next-line no-await-in-loop
          await expectKept(64 + i);
        }
        await reader.close();
      });

      // On iOS every command also sends the end of a momentum. Android sends
      // nothing else, but its answer comes while the finger is still down.
      test.each([
        [64, 'at once'],
        [200, 'at once'],
        // Android leaves out the event of a command right after another one.
        ...(os === 'android' ? [[100, 'with the next scroll']] : []),
      ])(
        'a command that moves the text to %i under the finger, reported %s, does not count',
        async (y, report) => {
          const { store, reader, device, replyToAll, runLateCommand } =
            await openAndChoose();
          const { length } = store.saves;
          const saved = getSaved(store);
          const list = device.getList(reader.getPage());
          await reader.beginDrag();
          await reader.move(-8);
          list.lastEventAt = report === 'at once' ? -Infinity : device.now;
          await runLateCommand(y);
          if (os === 'android') {
            await replyToAll();
          }
          await reader.move(8);
          // Not even if the app goes away during the drag.
          await emitAppState('background');
          await reader.move(8);
          await reader.endDrag();
          await reader.run(300);
          await emitAppState('background');
          expect(list.scrollY).toBeCloseTo(y + 16, 1);
          expect(store.saves).toHaveLength(length);
          expect(getSaved(store)).toEqual(saved);
          // The finger still decides.
          await reader.drag(400);
          await reader.drag(-400);
          await reader.run(300);
          expect(store.saves.length).toBeGreaterThan(length);
          expectSaved(store, reader.getPlace());
          await reader.close();
        },
      );

      test('no command follows that could move the text later on', async () => {
        const { store, reader, device, obeyFromNowOn, replyToAll } =
          await openAndChoose();
        const list = device.getList(reader.getPage());
        obeyFromNowOn();
        const sent = [];
        const { push } = list.commands;
        list.commands.push = (y) => {
          sent.push(y);
          return push.call(list.commands, y);
        };
        await replyToAll();
        for (let i = 0; i < 3; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await reader.drag(-60);
          // eslint-disable-next-line no-await-in-loop
          await reader.run(300);
          expectSaved(store, reader.getPlace());
        }
        expect(sent).toEqual([]);
        await reader.close();
      });

      if (os === 'android') {
        test('a command that still waits for a layout is dropped', async () => {
          const { store, reader, device, obeyFromNowOn, replyToAll } =
            await openAndChoose();
          const list = device.getList(reader.getPage());
          list.stuckY = 64;
          obeyFromNowOn();
          await replyToAll();
          await reader.run(300);
          const { scrollY } = list;
          const saved = getSaved(store);
          await setWindow({ height: WINDOW.height - 50 });
          await reader.run(300);
          await emitAppState('background');
          // Every other try is a pixel off.
          expect(Math.abs(list.scrollY - scrollY)).toBeLessThan(2);
          expect(getSaved(store)).toEqual(saved);
          await reader.close();
        });

        test('a command that runs with a new layout during a drag does not count', async () => {
          const { store, reader, device, obeyFromNowOn, replyToAll } =
            await openAndChoose();
          const list = device.getList(reader.getPage());
          list.stuckY = 64;
          obeyFromNowOn();
          await replyToAll();
          const saves = store.saves.length;
          device.repliesFrom = 0;
          await reader.beginDrag();
          await reader.move(-8);
          await setWindow({ height: WINDOW.height - 50 });
          await reader.move(-8);
          await reader.endDrag();
          await reader.run(300);
          await emitAppState('background');
          expect(list.scrollY).toBeLessThan(65);
          expect(store.saves).toHaveLength(saves);
          await reader.close();
        });
      }

      test('a scroll without a finger counts again after a lost reply', async () => {
        const { reader, device, replyToAll, expectKept, expectScrollSaved } =
          await openAndChoose();
        device.replies = [];
        await reader.run(10000);
        // Scrolling asks again.
        await expectKept();
        await replyToAll();
        await expectScrollSaved();
        await reader.close();
      });

      test('replies never run out', async () => {
        const { reader, device, replyToAll } = await openAndChoose();
        await replyToAll();
        const { afterScrollCommands } = reader.getPage().props;
        const onDone = jest.fn();
        for (let i = 0; i < 11000; i += 1) {
          afterScrollCommands(onDone);
          device.reply(1);
          device.reply(1);
        }
        expect(onDone).toHaveBeenCalledTimes(11000);
        await reader.close();
      });

      test('gestures count even if no reply ever comes', async () => {
        const { store, reader, device, choose, chooseAgain, ...rest } =
          await openAndChoose();
        device.replies = [];
        await reader.run(10000);
        await rest.expectKept();
        await choose();
        await reader.fling(-100);
        await reader.run(300);
        expectSaved(store, reader.getPlace());
        if (os === 'ios') {
          await reader.tapStatusBar();
          await reader.run(300);
          expect(reader.getPlace()).toMatchObject({ block: 0, offset: 0 });
          expectSaved(store, reader.getPlace());
        }
        // The next question also answers the lost one.
        await chooseAgain(17);
        await rest.replyToAll();
        await rest.expectScrollSaved();
        await reader.close();
      });
    });

    // The old target is then the end of the page, where reading ends as well.
    test('is replaced by the end of the page, scrolled to with a mouse wheel', async () => {
      const { store, reader, list, scrollable } = await openShortPage(
        800,
        0.9,
        [100, WINDOW.height],
      );
      const { props } = reader.getPage().findByType('RCTScrollView');
      const send = (name) =>
        act(async () => props[name](reader.device.getEvent(list)));
      // Android sends no drag for a wheel, and the momentum after the scroll.
      const wheel = async (dy) => {
        await reader.move(dy, 1);
        await send('onMomentumScrollBegin');
        await reader.run(100);
        await send('onMomentumScrollEnd');
        await reader.run(300);
      };
      await reader.drag(scrollable);
      await reader.run(3000);
      await wheel(-80);
      expectSaved(store, reader.getPlace());
      await wheel(80);
      expect(list.scrollY).toBeCloseTo(scrollable, 1);
      expectSaved(store, reader.getPlace());
      await reader.drag(-60);
      await reader.run(300);
      expectSaved(store, reader.getPlace());
      await reader.close();
    });

    test('is replaced once the reader reads on in a short page', async () => {
      const { store, reader, list, scrollable } = await openShortPage(
        800,
        0.1,
        [100, WINDOW.height],
      );
      await reader.drag(8);
      await reader.run(300);
      expect(store.saves).toEqual([]);
      await reader.drag(scrollable);
      await reader.run(300);
      expect(list.scrollY).toBeCloseTo(scrollable, 1);
      expect(store.saves).toHaveLength(1);
      expectSaved(store, reader.getPlace());
      await reader.close();
    });

    test('stays saved in a page that hardly scrolls', async () => {
      const { store, reader } = await openShortPage(552, 0.5, [0, 40]);
      await reader.drag(12);
      await reader.run(300);
      await reader.drag(100);
      await reader.run(300);
      await emitAppState('background');
      await reader.close();
      expect(store.saves).toEqual([]);
    });

    test.each([
      ['top', 552],
      ['bottom', 552],
      ['top', 800],
      ['bottom', 800],
    ])(
      'stays saved when the text is pulled beyond the %s and springs back (%i characters)',
      async (edge, length) => {
        const { store, reader, list, scrollable } = await openShortPage(
          length,
          0.1,
          [0, WINDOW.height],
        );
        const { props } = reader.getPage().findByType('RCTScrollView');
        const start = edge === 'top' ? 0 : scrollable;
        const pulled = start + (edge === 'top' ? -300 : 300);
        const send = (name, scrollY) =>
          act(async () =>
            props[name](reader.device.getEvent({ ...list, scrollY })),
          );
        const { instance } = reader.getPage();
        instance.scrollY = start;
        list.scrollY = start;
        await send('onScrollBeginDrag', start);
        await send('onScroll', pulled);
        // The finger rests there for a while.
        await reader.run(300);
        await emitAppState('background');
        expect(store.saves).toEqual([]);
        await send('onScrollEndDrag', pulled);
        await send('onMomentumScrollBegin', pulled);
        await send('onScroll', start);
        await send('onMomentumScrollEnd', start);
        await reader.run(300);
        await emitAppState('background');
        await reader.close();
        expect(store.saves).toEqual([]);
      },
    );

    test('the slider still gets to a block that was never rendered', async () => {
      const { store, reader, obeyFromNowOn } = await openInVain(SHOWN, {
        text: makeText(300000),
      });
      const { device } = reader;
      const { instance } = reader.getPage();
      const at = (pageY) => ({ nativeEvent: { pageY } });
      device.repliesFrom = Infinity;
      obeyFromNowOn();
      const { scrollTo } = ScrollView.prototype;
      const sent = [];
      const spy = jest
        .spyOn(ScrollView.prototype, 'scrollTo')
        .mockImplementation(function record(options) {
          if (device.lists.has(this)) {
            sent.push(options.y);
          }
          scrollTo.call(this, options);
        });
      await act(async () => instance.props.onToggleHeader());
      await act(async () => instance.handleModalGrant(at(100)));
      sent.length = 0;
      await act(async () => instance.handleModalMove(at(400)));
      await act(async () => instance.handleModalRelease());
      expect(store.saves).toHaveLength(1);
      const { block } = getSaved(store);
      expect(instance.blockLayouts[block]).toBeUndefined();
      await act(async () => {
        while (device.replies.length) {
          device.reply(1);
        }
      });
      expect(sent).not.toContain(0);
      await reader.run(3000);
      spy.mockRestore();
      expectSaved(store, reader.getPlace());
      expect(store.saves).toHaveLength(1);
      await reader.close();
    });

    test.each(['slider', 'page link'])(
      'is replaced at once by the %s',
      async (kind) => {
        const { store, reader, obeyFromNowOn } = await openInVain();
        await touchText(reader);
        const { instance } = reader.getPage();
        const at = (pageY) => ({ nativeEvent: { pageY } });
        // A tap on the slider moves nothing.
        await act(async () => instance.props.onToggleHeader());
        await act(async () => instance.handleModalGrant(at(100)));
        await act(async () => instance.handleModalMove(at(100)));
        await act(async () => instance.handleModalRelease());
        await reader.run(300);
        expect(store.saves).toEqual([]);

        obeyFromNowOn();
        if (kind === 'slider') {
          await act(async () => instance.handleModalGrant(at(100)));
          await act(async () => instance.handleModalMove(at(200)));
          await act(async () => instance.handleModalRelease());
        } else {
          await act(async () => {
            reader.tree.root.findByType(NovelViewer).props.onPressPageLink('1');
          });
        }
        await reader.run(2000);
        expect(store.saves).toHaveLength(1);
        expectSaved(store, reader.getPlace());
        await reader.drag(100);
        await reader.run(300);
        expect(store.saves).toHaveLength(2);
        expectSaved(store, reader.getPlace());
        await reader.close();
      },
    );
  });

  test('drag feedback and one-shot undo return to the original block despite a late native event', async () => {
    const store = makeStore({ text: LONG_PAGE });
    const reader = await readOn(store);
    const origin = reader.getPlace();
    const page = reader.getPage().instance;
    const at = (pageY) => ({ nativeEvent: { pageY } });
    const ids = (id) => reader.tree.root.findAll(n => typeof n.type === 'string' && n.props.testID === id);
    const button = () => reader.tree.root.findAll(n => n.props.testID === 'novel-seek-undo' && typeof n.props.onPress === 'function')[0];
    // The simulated onScroll stream is throttled; drag-end carries the final
    // offset. The origin must reflect that latest native observation.
    expect(Math.abs(page.nativeScrollY - reader.device.getList(reader.getPage()).scrollY)).toBeLessThanOrEqual(3);
    const before = page.getBookPercent(page.getRatio()).toFixed(1);
    await act(async () => page.props.onToggleHeader());
    const oldHandlers = reader.getPage().findByType(FlatList).props;
    await act(async () => page.handleModalGrant(at(0)));
    await act(async () => page.handleModalMove(at(140)));
    expect(ids('novel-seek-feedback')).toHaveLength(1);
    expect(ids('novel-progress-label')).toHaveLength(0);
    expect(ids('novel-seek-feedback')[0].props.pointerEvents).toBe('none');
    await act(async () => page.handleModalRelease());
    expect(ids('novel-seek-feedback')).toHaveLength(0);
    expect(ids('novel-progress-label')).toHaveLength(1);
    const undo = button();
    expect(undo.props.accessibilityRole).toBe('button');
    expect(undo.props.accessibilityLabel).toContain(before + '%');
    const press = undo.props.onPress;
    await act(async () => { press(); press(); });
    const newList = reader.getPage().findByType(FlatList);
    expect(newList.props.onScroll).not.toBe(oldHandlers.onScroll);
    await act(async () => oldHandlers.onScroll({ nativeEvent: { contentOffset: { y: 1 } } }));
    await reader.run(3000);
    expect(button()).toBeUndefined();
    expectSamePlace(reader.getPlace(), origin);
    expectSaved(store, origin);
    const saved = { ...getSaved(store) };
    await act(async () => { press(); oldHandlers.onScroll({ nativeEvent: { contentOffset: { y: 9999 } } }); });
    await reader.run(500);
    expect(getSaved(store)).toEqual(saved);
    await reader.close();
  });

  test('tap, round trip and a stale undo after closing the menu never jump', async () => {
    const store = makeStore({ text: LONG_PAGE });
    const reader = await readOn(store);
    const page = reader.getPage().instance;
    const at = (pageY) => ({ nativeEvent: { pageY } });
    const button = () => reader.tree.root.findAll(n => n.props.testID === 'novel-seek-undo' && typeof n.props.onPress === 'function')[0];
    await act(async () => page.props.onToggleHeader());
    await act(async () => { page.handleModalGrant(at(0)); page.handleModalMove(at(0)); page.handleModalRelease(); });
    expect(button()).toBeUndefined();
    await act(async () => { page.handleModalGrant(at(0)); page.handleModalMove(at(100)); page.handleModalMove(at(0)); page.handleModalRelease(); });
    expect(button()).toBeUndefined();
    await reader.run(300);
    await act(async () => { page.handleModalGrant(at(0)); page.handleModalMove(at(100)); page.handleModalRelease(); });
    const stale = button().props.onPress;
    const beforeKey = page.state.listKey;
    await act(async () => page.props.onToggleHeader());
    await act(async () => page.props.onToggleHeader());
    expect(button()).toBeUndefined();
    await act(async () => stale());
    expect(page.state.listKey).toBe(beforeKey);
    await reader.close();
  });

  test('is reached step by step in a very long novel', async () => {
    const text = makeText(300000);
    const progress = { [NOVEL_ID]: { page: 0, block: 180, offset: 0.7 } };
    const store = makeStore({ text, progress });
    const reader = openReader(store);
    let mounted = reader.getMountedBlockCount();
    expect(mounted).toBeLessThanOrEqual(20);
    while (reader.isLoading()) {
      // eslint-disable-next-line no-await-in-loop
      await reader.run(FRAME);
      const count = reader.getMountedBlockCount();
      expect(count - mounted).toBeLessThanOrEqual(25);
      mounted = count;
    }
    expect(reader.device.now).toBeLessThan(RESTORE_TIME_LIMIT / 2);
    await reader.run(2000);
    expect(reader.shown.length).toBeGreaterThan(100);
    reader.shown.forEach(({ block, offset }) => {
      expect(block).toBe(180);
      expect(offset).toBeCloseTo(0.7, 2);
    });
    // The blocks above are only kept until then.
    expect(reader.getMountedBlockCount()).toBeLessThan(25);
    await reader.drag(-3000);
    await reader.run(300);
    await reader.drag(3000);
    await reader.run(300);
    expect(reader.getPlace().block).toBe(180);
    expect(reader.getPlace().offset).toBeCloseTo(0.7, 2);
    await reader.close();
  });

  test.each([200, 500, 1500])(
    'is reached on a device that needs %i ms to mount the blocks',
    async (time) => {
      const progress = { [NOVEL_ID]: { page: 0, block: 25, offset: 0.4 } };
      const store = makeStore({ text: makeText(60000), progress });
      const reader = openReader(store);
      await reader.run(FRAME);
      reader.device.busyFrames = Math.floor(time / FRAME);
      await reader.run(3000);
      expect(reader.shown.length).toBeGreaterThan(50);
      reader.shown.forEach(({ block, offset }) => {
        expect(block).toBe(25);
        expect(offset).toBeCloseTo(0.4, 2);
      });
      await reader.close();
      expect(store.saves).toEqual([]);
    },
  );

  test('is not reopened again and again when the list stays wrong', async () => {
    const progress = { [NOVEL_ID]: { page: 0, block: 25, offset: 0.4 } };
    const store = makeStore({ text: makeText(60000), progress });
    const reader = openReader(store);
    const { instance } = reader.getPage();
    jest.spyOn(instance, 'isScreenRendered').mockReturnValue(false);
    const restartList = jest.spyOn(instance, 'restartList');
    await reader.run(8000);
    expect(restartList).toHaveBeenCalledTimes(3);
    expect(reader.isLoading()).toBe(false);
    expect(reader.getMountedBlockCount()).toBeGreaterThan(25);
    expect(reader.getPlace().block).toBe(25);
    expect(reader.getPlace().offset).toBeCloseTo(0.4, 2);

    // The next place gets as many tries.
    await reader.drag(300);
    await reader.run(8000);
    expect(restartList).toHaveBeenCalledTimes(6);
    expect(reader.isLoading()).toBe(false);
    await reader.close();
  });

  test('a tap still toggles the header while the place is looked for', async () => {
    const store = makeStore({
      text: LONG_PAGE,
      progress: { [NOVEL_ID]: { page: 0, block: 4, offset: 0.4 } },
    });
    const reader = openReader(store);
    await reader.tap();
    expect(reader.tree.root.findAllByType('PXHeader')).toHaveLength(1);
    await reader.run(500);
    expect(reader.getPlace().block).toBe(4);
    await reader.tap();
    expect(reader.tree.root.findAllByType('PXHeader')).toHaveLength(0);
    await reader.close();
  });

  test.each([
    ['page', { page: 1 }, 1],
    ['list index', { pageIndex: 1 }, 1],
  ])(
    'saved by an older version as a %s is the top of that page',
    async (_name, entry, index) => {
      const progress = { [NOVEL_ID]: entry };
      const store = makeStore({ text: pagesOf('一', '二', '三'), progress });
      const reader = openReader(store);
      await reader.run(500);
      expect(reader.shown.length).toBeGreaterThan(25);
      reader.shown.forEach((shown) =>
        expect(shown).toMatchObject({ page: index, block: 0, offset: 0 }),
      );
      await emitAppState('background');
      expect(store.getState().readingProgress).toEqual(progress);
      await reader.drag(3000);
      await reader.run(300);
      const place = reader.getPlace();
      await reader.close();
      expectSaved(store, place);

      const reopened = openReader(store);
      await reopened.run(500);
      reopened.shown.forEach((shown) => expectSamePlace(shown, place));
      await reopened.close();
    },
  );

  describe.each([LEFT_TO_RIGHT, RIGHT_TO_LEFT])('with pages in %s', (dir) => {
    const text = pagesOf('一', '二', '三', '四', '五');
    // Pages in reading order, whatever the order in the list is.
    const toIndex = (page) => (dir === RIGHT_TO_LEFT ? 4 - page : page);

    test('returning to a long page updates its own whole-book percentage without another scroll', async () => {
      const store = makeStore({ text, direction: dir });
      const reader = openReader(store);
      await reader.run(300);
      await reader.drag(2500);
      await reader.run(600);
      const first = getSaved(store);
      expect(first.block).toBeGreaterThan(0);
      const info = () => store.getState().readingProgressInfo.byId[NOVEL_ID];
      expect(info().tenths).toBeGreaterThan(0);

      await reader.swipeTo(toIndex(1));
      await reader.run(600);
      expect(info().tenths).toBe(200);
      await reader.swipeTo(toIndex(0));
      await reader.run(600);
      expect(getSaved(store)).toEqual(first);
      const sample = reader.getPage().instance.getMeasuredProgress();
      expect(sample).not.toBeNull();
      const expected = bookProgress(0, 5, sample.ratio, sample.end, sample.measured);
      expect(info()).toMatchObject(expected);
      expect(info().tenths).toBeGreaterThan(0);
      await reader.close();
    });

    test('is kept for each page, and saved for the shown one', async () => {
      const store = makeStore({ text, direction: dir });
      const reader = openReader(store);
      await reader.run(300);
      expect(reader.getPlace()).toMatchObject({ page: toIndex(0), block: 0 });
      await reader.drag(2500);
      await reader.run(300);
      const first = reader.getPlace();
      expectSaved(store, { ...first, page: 0 });

      await reader.swipeTo(toIndex(1));
      await reader.run(300);
      expect(getSaved(store)).toEqual({ page: 1 });
      await reader.drag(4000);
      await reader.run(300);
      const second = reader.getPlace();
      expect(second.page).toBe(toIndex(1));
      expectSaved(store, { ...second, page: 1 });

      await reader.swipeTo(toIndex(0));
      await reader.run(300);
      expectSamePlace(reader.getPlace(), first);
      expectSaved(store, { ...first, page: 0 });
      await reader.swipeTo(toIndex(1));
      await reader.run(300);
      expectSamePlace(reader.getPlace(), second);
      await reader.close();
      expectSaved(store, { ...second, page: 1 });

      const restarted = restart(store, text);
      const reopened = openReader(restarted);
      await loadText(restarted, text);
      await reopened.run(1000);
      expect(reopened.shown.length).toBeGreaterThan(50);
      reopened.shown.forEach((shown) => expectSamePlace(shown, second));
      // Only this page and its neighbours were needed.
      expect(reopened.device.getPages()).toHaveLength(3);
      // The page before it starts at its top, and this one stays as it is.
      await reopened.swipeTo(toIndex(0));
      await reopened.run(300);
      expect(reopened.getPlace()).toMatchObject({ block: 0, offset: 0 });
      expect(getSaved(restarted)).toEqual({ page: 0 });
      await reopened.swipeTo(toIndex(1));
      await reopened.run(300);
      expectSamePlace(reopened.getPlace(), second);
      await reopened.close();
      expectSaved(restarted, { ...second, page: 1 });
    });

    test('of a page that still moves does not replace the shown one', async () => {
      const store = makeStore({ text, direction: dir });
      const reader = openReader(store);
      await reader.run(300);
      await reader.drag(2500);
      // Before the scroll counts as ended.
      await reader.swipeTo(toIndex(1));
      await reader.run(1000);
      expect(getSaved(store)).toEqual({ page: 1 });
      await emitAppState('background');
      await reader.close();
      expect(getSaved(store)).toEqual({ page: 1 });
    });

    test('is the top of the page that a page link leads to', async () => {
      const store = makeStore({ text, direction: dir });
      const reader = openReader(store);
      const follow = (page) =>
        act(async () => {
          reader.tree.root
            .findByType(NovelViewer)
            .props.onPressPageLink(String(page + 1));
        });
      await reader.run(300);
      await reader.swipeTo(toIndex(1));
      await reader.drag(4000);
      await reader.run(300);
      const second = reader.getPlace();
      await reader.swipeTo(toIndex(2));
      await reader.drag(3000);
      await reader.run(300);
      const third = reader.getPlace();

      await follow(1);
      await reader.run(300);
      expect(reader.getPlace()).toMatchObject({
        page: toIndex(1),
        block: 0,
        offset: 0,
      });
      expect(getSaved(store)).toEqual({ page: 1 });
      await reader.swipeTo(toIndex(2));
      await reader.run(300);
      expectSamePlace(reader.getPlace(), third);

      // The same for the page that was opened at its place.
      await reader.close();
      const reopened = openReader(store);
      await reopened.run(500);
      expectSamePlace(reopened.getPlace(), third);
      await act(async () => {
        reopened.tree.root.findByType(NovelViewer).props.onPressPageLink('2');
      });
      await reopened.run(300);
      expect(second.block).toBeGreaterThan(0);
      expect(reopened.getPlace()).toMatchObject({ block: 0, offset: 0 });
      await reopened.swipeTo(toIndex(2));
      await reopened.run(300);
      expectSamePlace(reopened.getPlace(), third);
      expectSaved(store, { ...third, page: 2 });
      await reopened.close();
    });
  });

  test.each([
    ['in the rendered text', LONG_PAGE, 0.3],
    ['far below the rendered text', makeText(120000), 0.6],
  ])('is saved when the slider is released %s', async (_name, text, ratio) => {
    const store = makeStore({ text });
    const reader = openReader(store);
    await reader.run(500);
    const { instance } = reader.getPage();
    await act(async () => instance.props.onToggleHeader());
    const trackHeight = instance.getModalTrackHeight() - 60;
    const at = (y) => ({ nativeEvent: { pageY: 100 + y } });
    await act(async () => instance.handleModalGrant(at(0)));
    for (let step = 1; step <= 10; step += 1) {
      // eslint-disable-next-line no-await-in-loop
      await act(async () =>
        instance.handleModalMove(at((trackHeight * ratio * step) / 10)),
      );
      // eslint-disable-next-line no-await-in-loop
      await reader.run(FRAME);
    }
    expect(store.saves).toHaveLength(0);
    await act(async () => instance.handleModalRelease());
    await act(async () => instance.props.onToggleHeader());
    expect(store.saves).toHaveLength(1);
    await reader.run(3000);
    const place = reader.getPlace();
    const { length } = reader.getPage().props.blocks;
    expect(Math.abs(place.block / length - ratio)).toBeLessThan(0.1);
    expectSaved(store, place);
    // Finding the place does not count as another scroll.
    await reader.close();
    expect(store.saves).toHaveLength(1);

    const reopened = openReader(store);
    await reopened.run(3000);
    reopened.shown.forEach((shown) => expectSamePlace(shown, place));
    await reopened.close();
  });

  test('is saved when the text is touched before the slider got there', async () => {
    const store = makeStore({ text: makeText(300000) });
    const reader = openReader(store);
    await reader.run(500);
    const { instance } = reader.getPage();
    const at = (pageY) => ({ nativeEvent: { pageY } });
    await act(async () => instance.handleModalGrant(at(100)));
    await act(async () => instance.handleModalMove(at(400)));
    await act(async () => instance.handleModalRelease());
    expect(store.saves).toHaveLength(1);
    // Many blocks have to be rendered on the way.
    await reader.run(80);
    const { block } = getSaved(store);
    expect(reader.getPlace().block).toBeLessThan(block - 10);
    await reader.drag(200);
    await reader.run(300);
    const place = reader.getPlace();
    expect(place.block).toBeLessThan(block - 10);
    expect(store.saves).toHaveLength(2);
    expectSaved(store, place);
    await setWindow({ width: 700, height: 740 });
    await reader.run(2000);
    expect(reader.getPlace().block).toBe(place.block);
    expect(reader.getPlace().offset).toBeCloseTo(place.offset, 2);
    await reader.close();
  });
});

test('the top of the page counts as reached when Android leaves out the event', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const store = makeStore({ text: LONG_PAGE });
  const reader = openReader(store);
  await reader.run(300);
  await reader.beginDrag();
  // The last event of these comes just before the list is told to scroll.
  await reader.move(4000, 6);
  await act(async () => {
    reader.tree.root.findByType(NovelViewer).props.onPressPageLink('1');
  });
  await reader.run(400);
  expect(reader.getPlace().block).toBe(0);
  const [pill] = reader.tree.root.findAll(
    (node) => node.type === 'Text' && /%$/.test(textOf(node)),
  );
  expect(textOf(pill)).toBe('0.0%');
  await reader.close();
});

// Until its pictures get their size the whole page can fit on the screen. iOS
// lets it be pulled all the same, Android then sends nothing.
test.each([-60, 60])(
  'the place stays when iOS pulls a page without its pictures by %i',
  async (pulled) => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const text = `[uploadedimage:1]${makeText(300)}[uploadedimage:2]`;
    const place = { page: 0, block: 1, offset: 0.4 };
    const store = makeStore({ text, progress: { [NOVEL_ID]: place } });
    const reader = openReader(store);
    const { device } = reader;
    device.imageHeights = { 1: 20, 2: 20 };
    await reader.run(300);
    expect(reader.isLoading()).toBe(false);
    const list = device.getList(reader.getPage());
    expect(list.contentHeight).toBeLessThan(WINDOW.height);

    const { props } = reader.getPage().findByType('RCTScrollView');
    const send = (name, scrollY) =>
      act(async () => props[name](device.getEvent({ ...list, scrollY })));
    await send('onScrollBeginDrag', 0);
    await send('onScroll', pulled);
    await emitAppState('background');
    await send('onScrollEndDrag', pulled);
    await send('onMomentumScrollBegin', pulled);
    await send('onScroll', 0);
    await send('onMomentumScrollEnd', 0);
    await reader.run(300);

    device.imageHeights = { 1: 600, 2: 700 };
    await reader.run(1000);
    const shown = reader.getPlace();
    expectSamePlace(shown, { ...place, height: shown.height });
    await reader.close();
    expect(store.saves).toEqual([]);
  },
);
