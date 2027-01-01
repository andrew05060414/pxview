import { NativeModules } from 'react-native';
import {
  createReporter,
  eventMiddleware,
} from '../../src/common/helpers/pxviewEvents';
import { createActivityTracker } from '../../src/common/helpers/activityTracker';
import { MAX_EVENTS } from '../../src/common/helpers/activityOutbox';
import {
  bookmarkNovel,
  bookmarkNovelSuccess,
} from '../../src/common/actions/bookmarkNovel';
import {
  followUser,
  followUserSuccess,
  unfollowUserSuccess,
} from '../../src/common/actions/followUser';
import { fetchSearchNovels } from '../../src/common/actions/searchNovels';
import { READING_PROGRESS } from '../../src/common/constants/actionTypes';

const endpoint = 'https://pxread.example:18000';
const batchUrl = endpoint + '/api/events/pxview/batch';
const MINUTE = 60 * 1000;

const entities = {
  novels: {
    1: { id: 1, user: 9, title: 'Novel', tags: [{ name: 'tag' }] },
    2: { id: 2, user: 9, title: 'Second' },
  },
  illusts: { 3: { id: 3, user: 8, title: 'Image', tags: [] } },
  users: {
    8: { is_followed: false },
    9: { name: 'Author', is_followed: true },
  },
};
const novels = [entities.novels[1], entities.novels[2]];

const tab = (name) => ({
  key: 'Main-1',
  name: 'Main',
  state: {
    index: 1,
    routes: [
      { key: 'other-1', name: 'MyPageTab' },
      { key: `${name}-1`, name },
    ],
  },
});
const stack = (...routes) => ({ index: routes.length - 1, routes });
const novel = (index, key = 'NovelDetail-1') => ({
  key,
  name: 'NovelDetail',
  params: { items: novels, index, parentListKey: 'list' },
});
const reader = {
  key: 'NovelReader-1',
  name: 'NovelReader',
  params: { novelId: 1 },
};
const author = { key: 'User-1', name: 'UserDetail', params: { userId: 9 } };

let storage, network, app, post, cancel, setItem;

const start = () => {
  const reporter = createReporter();
  const tracker = createActivityTracker(reporter.record, reporter.isRecording);
  reporter.subscribe(tracker.onSettings);
  const state = { entities, readingProgressInfo: { byId: {} } };
  const store = { getState: () => state };
  const onAppState = [tracker.onAppState];
  reporter.start(
    {
      getItem: async (key) => storage[key] ?? null,
      setItem: (key, value) => setItem(key, value),
    },
    { read: async () => 'fixture', write: async () => {} },
    { addEventListener: (fn) => (network = fn) },
    { addEventListener: (_, fn) => onAppState.push(fn) },
  );
  app = (status) => onAppState.forEach((fn) => fn(status));
  const legacy = eventMiddleware(reporter, tracker.source)(store)((a) => a);
  return {
    reporter,
    go: (...routes) => tracker.onNavigation(stack(...routes)),
    dispatch: tracker.middleware(store)(legacy),
  };
};
const wait = (ms) => jest.advanceTimersByTimeAsync(ms);
const sent = () =>
  post.mock.calls
    .filter(([url]) => url === batchUrl)
    .flatMap(([, , body]) => JSON.parse(body).events);

beforeEach(() => {
  jest.useFakeTimers();
  storage = {};
  setItem = async (key, value) => {
    storage[key] = value;
  };
  cancel = jest.fn();
  post = jest.fn().mockResolvedValue(202);
  NativeModules.PXEventTransport = { post, cancel };
});
afterEach(() => {
  delete NativeModules.PXEventTransport;
  jest.useRealTimers();
});

it('tells roaming recommendations from visiting a followed author', async () => {
  const { reporter, go } = start();
  await reporter.configure(true, endpoint, 'fixture');
  await reporter.setActivity(true);

  go(tab('Recommended'));
  await wait(3000);
  go(tab('Recommended'), novel(0));
  await wait(2000);
  go(tab('Recommended'), novel(1));
  await wait(8000);
  go(tab('Recommended'), novel(1), author);
  await wait(1000);
  go(tab('Recommended'), novel(1), author, novel(0, 'NovelDetail-2'));
  await wait(1000);
  go(tab('NewWorks'));
  await wait(1000);
  go(tab('NewWorks'), {
    key: 'Detail-1',
    name: 'Detail',
    params: { illustId: '3' },
  });
  await wait(MINUTE);

  const summary = sent().map((event) =>
    [
      event.type,
      event.item_type,
      event.item_id,
      event.source_surface,
      event.root_surface,
      event.trigger ?? event.duration_ms,
      event.quick_exit,
    ].join(' '),
  );
  expect(summary).toEqual([
    'open novel 1 recommended recommended tap ',
    'leave novel 1 recommended recommended 2000 true',
    'open novel 2 recommended recommended swipe ',
    'open author 9 series recommended tap ',
    'open novel 1 author_profile recommended tap ',
    'browse   recommended recommended 3000 ',
    'leave novel 2 recommended recommended 8000 false',
    'leave author 9 series recommended 1000 false',
    'leave novel 1 author_profile recommended 1000 true',
    'open illust 3 link link link ',
  ]);
  expect(sent()[4]).toMatchObject({
    source_author_id: 9,
    author_followed: true,
    position: 0,
    title: 'Novel',
    tags: ['tag'],
  });
});

it('reports reading, searches and removals, and pauses in the background', async () => {
  const { reporter, go, dispatch } = start();
  await reporter.configure(true, endpoint, 'fixture');
  await reporter.setActivity(true);
  const progress = (tenths, completed = false) =>
    dispatch({
      type: READING_PROGRESS.EDIT,
      meta: { bookInfo: { tenths, completed, updatedAt: 1 } },
      payload: { novelId: 1, page: 0 },
    });

  go(tab('Trending'));
  dispatch(fetchSearchNovels('key', '百合', { sort: 'date', period: null }));
  dispatch(fetchSearchNovels('key', '百合', {}, 'offset=30'));
  const search = { key: 'S-1', name: 'SearchResult', params: { word: '百合' } };
  go(tab('Trending'), search);
  go(tab('Trending'), search, novel(0));
  dispatch(bookmarkNovel(1));
  dispatch(bookmarkNovelSuccess(1));
  dispatch(unfollowUserSuccess(9));
  go(tab('Trending'), search, novel(0), reader);
  progress(20);
  progress(50);
  progress(120);
  await wait(5000);
  app('background');
  await wait(MINUTE);
  app('active');
  progress(1000, true);
  await wait(7000);
  go(tab('Trending'), search);
  await wait(MINUTE);

  const find = (type) => sent().filter((event) => event.type === type);
  expect(find('search')).toEqual([
    expect.objectContaining({
      source_screen: 'Trending',
      root_surface: 'trending',
      search: { word: '百合', target: 'novel', filters: { sort: 'date' } },
    }),
  ]);
  expect(find('unfollow')).toEqual([
    expect.objectContaining({ item_id: 9, source_surface: 'search' }),
  ]);
  expect(find('read_progress').map((event) => event.progress)).toEqual([
    12, 100,
  ]);
  const reading = find('read_leave');
  expect(reading.map(({ duration_ms, final }) => [duration_ms, final])).toEqual(
    [
      [5000, false],
      [12000, true],
    ],
  );
  expect(reading[0].visit_id).toBe(reading[1].visit_id);
  expect(reading[1]).toMatchObject({
    source_surface: 'search',
    progress_start: 2,
    progress: 100,
    completed: true,
    quick_exit: false,
  });
  const bookmark = post.mock.calls.find(([url]) => url !== batchUrl);
  expect(JSON.parse(bookmark[2])).toMatchObject({
    type: 'bookmark_novel',
    source_surface: 'search',
    root_surface: 'trending',
  });
});

it('keeps a bounded queue offline, sends it once and backs off from a failing server', async () => {
  const { reporter, go } = start();
  await reporter.configure(true, endpoint, 'fixture');
  await reporter.setActivity(true);
  network({ isConnected: false });
  for (let i = 0; i < MAX_EVENTS; i += 1) {
    go(tab('Recommended'), novel(i % 2));
  }
  await wait(MINUTE);
  expect(post).not.toHaveBeenCalled();
  expect(reporter.activityCount()).toBe(MAX_EVENTS);
  app('background');
  await wait(0);

  // Another start of the app, with a PXRead that does not know the address yet.
  jest.clearAllTimers();
  post.mockResolvedValue(405);
  const restarted = start().reporter;
  await wait(60 * MINUTE);
  expect(restarted.activityCount()).toBe(MAX_EVENTS);
  expect(post.mock.calls.length).toBeLessThan(10);

  post.mockClear();
  post.mockResolvedValue(202);
  await wait(60 * MINUTE);
  expect(restarted.activityCount()).toBe(0);
  const ids = sent().map(({ id }) => id);
  expect(ids).toHaveLength(MAX_EVENTS);
  expect(new Set(ids).size).toBe(MAX_EVENTS);
});

it('asks before activity goes to another server, and forgets it when switched off', async () => {
  const { reporter, go } = start();
  await reporter.configure(true, endpoint, 'fixture');
  await reporter.setActivity(true);
  network({ isConnected: false });
  go(tab('Recommended'), novel(0));
  await wait(0);
  await expect(
    reporter.configure(true, 'https://other.example', 'fixture'),
  ).rejects.toThrow('queue');
  await reporter.setActivity(false);
  expect(reporter.activityCount()).toBe(0);
  go(tab('Recommended'), novel(1));
  await reporter.configure(true, 'https://other.example', 'fixture');
  network({ isConnected: true });
  await wait(2 * MINUTE);
  expect(post).not.toHaveBeenCalled();
  expect(reporter.isRecording()).toBe(false);
});

it.each([
  ['bookmarking it', bookmarkNovel(1), bookmarkNovelSuccess(1)],
  ['following its author', followUser(9), followUserSuccess(9)],
])('does not call it a quick exit after %s', async (_, request, success) => {
  const { reporter, go, dispatch } = start();
  await reporter.configure(true, endpoint, 'fixture');
  await reporter.setActivity(true);
  go(tab('Recommended'), novel(0));
  await wait(1000);
  dispatch(request);
  go(tab('Recommended'));
  // The answer of Pixiv may come after the work was closed.
  dispatch(success);
  await wait(MINUTE);
  expect(sent().find(({ type }) => type === 'leave')).toMatchObject({
    item_id: 1,
    duration_ms: 1000,
    quick_exit: false,
  });
});

it('never sends discarded activity to the next server', async () => {
  const { reporter, go } = start();
  await reporter.configure(true, endpoint, 'token-a');
  await reporter.setActivity(true);
  network({ isConnected: false });
  go(tab('Recommended'), novel(0));
  await wait(MINUTE);
  const next = ['https://other.example', 'token-b'];
  const { preview } = await reporter.configure(true, ...next).catch((e) => e);
  // The flush starts right before the new address takes effect.
  setItem = (key, value) => ({
    then: (resolve) => {
      storage[key] = value;
      resolve();
      network({ isConnected: true });
    },
  });
  await reporter.configure(true, ...next, { preview, choice: 'discard' });
  await wait(2 * MINUTE);
  expect(post).not.toHaveBeenCalled();
  expect(reporter.activityCount()).toBe(0);
});

it('sends nothing recorded before it was switched off', async () => {
  const { reporter, go } = start();
  await reporter.configure(true, endpoint, 'fixture');
  await reporter.setActivity(true);
  let answer;
  post.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  go(tab('Recommended'), novel(0));
  await wait(MINUTE);
  expect(post).toHaveBeenCalledTimes(1);
  const waiting = storage['pxview.activity.v1'];
  expect(JSON.parse(waiting).events).toHaveLength(1);

  await reporter.setActivity(false);
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(JSON.parse(storage['pxview.activity.v1']).events).toEqual([]);
  // The failure of the old request does not hold up what is recorded next.
  await reporter.setActivity(true);
  answer(500);
  await wait(0);
  for (let i = 0; i < 25; i += 1) go(tab('Recommended'), novel(i % 2 ? 0 : 1));
  await wait(0);
  expect(post).toHaveBeenCalledTimes(2);

  // The app was closed before the queue was emptied.
  await reporter.setActivity(false);
  jest.clearAllTimers();
  storage['pxview.activity.v1'] = waiting;
  post.mockClear();
  const restarted = start().reporter;
  await wait(2 * MINUTE);
  expect(post).not.toHaveBeenCalled();
  expect(restarted.activityCount()).toBe(0);
  expect(JSON.parse(storage['pxview.activity.v1']).events).toEqual([]);
});

it('records nothing under an older consent to report bookmarks', async () => {
  storage['pxview.events.v1'] = JSON.stringify({
    enabled: true,
    endpoint,
    hasToken: true,
    queue: [],
  });
  const { reporter, go, dispatch } = start();
  await wait(0);
  go(tab('Recommended'), novel(0));
  dispatch(fetchSearchNovels('key', '百合', {}));
  dispatch(bookmarkNovel(1));
  dispatch(bookmarkNovelSuccess(1));
  await wait(2 * MINUTE);
  expect(post).toHaveBeenCalledTimes(1);
  expect(JSON.parse(post.mock.calls[0][2])).toMatchObject({
    type: 'bookmark_novel',
  });
  expect(post.mock.calls[0][2]).not.toContain('source_surface');

  // Time before the switch does not count.
  await reporter.setActivity(true);
  await wait(3000);
  go(tab('Recommended'));
  await wait(MINUTE);
  expect(sent().map((event) => [event.type, event.duration_ms])).toEqual([
    ['open', undefined],
    ['leave', 3000],
  ]);
});

it('keeps the saved queue small enough for Android to read back', async () => {
  const { reporter } = start();
  await reporter.configure(true, endpoint, 'fixture');
  await reporter.setActivity(true);
  network({ isConnected: false });
  for (let i = 0; i < 500; i += 1) {
    reporter.record({ id: `event-${i}`, title: '字'.repeat(2000) });
  }
  await wait(MINUTE);
  const saved = storage['pxview.activity.v1'];
  expect(Buffer.byteLength(saved)).toBeLessThan(2 * 1024 * 1024);
  expect(JSON.parse(saved).events.pop().id).toBe('event-499');
});
