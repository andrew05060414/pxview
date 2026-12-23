import {
  createReporter,
  eventMiddleware,
} from '../../src/common/helpers/pxviewEvents';
import {
  bookmarkNovel,
  bookmarkNovelSuccess,
  bookmarkNovelFailure,
} from '../../src/common/actions/bookmarkNovel';
import {
  bookmarkIllust,
  bookmarkIllustSuccess,
} from '../../src/common/actions/bookmarkIllust';
import {
  followUser,
  followUserSuccess,
} from '../../src/common/actions/followUser';

const endpoint = 'https://pxread.example:18000';
const original = global.fetch;
let data, network, foreground;
const settle = async () => {
  await jest.advanceTimersByTimeAsync(0);
};
function setup() {
  const reporter = createReporter();
  reporter.start(
    {
      getItem: async () => data,
      setItem: async (_, value) => {
        data = value;
      },
    },
    { write: async () => {}, read: async () => 'fixture' },
    {
      addEventListener: (fn) => {
        network = fn;
      },
    },
    {
      addEventListener: (_, fn) => {
        foreground = fn;
      },
    },
  );
  const entities = {
    novels: {
      1: { user: 9, title: 'Novel', tags: [{ name: 'tag' }] },
      2: { user: 9, is_bookmarked: true },
    },
    illusts: { 3: { user: 8, title: 'Image' } },
    users: { 4: {} },
    userProfiles: {
      5: { user: { id: 5, is_followed: true } },
      6: { user: { id: 6, is_followed: false } },
    },
  };
  const dispatch = eventMiddleware(reporter)({
    getState: () => ({ entities }),
  })((action) => action);
  return { reporter, dispatch };
}
beforeEach(() => {
  jest.useFakeTimers();
  data = null;
  global.fetch = jest.fn().mockResolvedValue({ ok: true });
});
afterEach(() => {
  global.fetch = original;
  jest.useRealTimers();
});

it('reports only new successful actions with cached metadata', async () => {
  const { reporter, dispatch } = setup();
  await reporter.configure(true, endpoint + '/', 'fixture');
  dispatch(bookmarkNovel(2));
  dispatch(bookmarkNovelSuccess(2));
  dispatch(bookmarkNovel(1));
  dispatch(bookmarkNovelFailure(1));
  dispatch(bookmarkNovel(1, 'PRIVATE'));
  await settle();
  expect(fetch).not.toHaveBeenCalled();
  dispatch(bookmarkNovelSuccess(1));
  dispatch(bookmarkIllust(3));
  dispatch(bookmarkIllustSuccess(3));
  dispatch(followUser(4));
  dispatch(followUserSuccess(4));
  await settle();
  expect(
    fetch.mock.calls.map(([url, options]) => {
      expect(url).toBe(endpoint + '/api/events/pxview');
      expect(options.method).toBe('POST');
      expect(options.headers.Authorization).toBe('Bearer fixture');
      return JSON.parse(options.body);
    }),
  ).toEqual([
    {
      type: 'bookmark_novel',
      item_id: 1,
      author_id: 9,
      title: 'Novel',
      tags: ['tag'],
      bookmark_type: 'private',
      source: 'pxview',
      ts: expect.any(String),
    },
    {
      type: 'bookmark_illust',
      item_id: 3,
      author_id: 8,
      title: 'Image',
      bookmark_type: 'public',
      source: 'pxview',
      ts: expect.any(String),
    },
    {
      type: 'follow_author',
      item_id: 4,
      author_id: 4,
      source: 'pxview',
      ts: expect.any(String),
    },
  ]);
  expect(data).not.toContain('fixture');
});
it('ignores disabled actions and resumes a deduplicated outbox after restart', async () => {
  const { reporter, dispatch } = setup();
  const follow = () => {
    dispatch(followUser(4));
    dispatch(followUserSuccess(4));
  };
  follow();
  await reporter.configure(true, endpoint);
  await settle();
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockRejectedValueOnce(new Error('offline'));
  follow();
  follow();
  await settle();
  expect(JSON.parse(data).queue).toHaveLength(1);
  jest.clearAllTimers();
  const restarted = setup().reporter;
  await settle();
  network({ isConnected: false });
  network({ isConnected: true });
  await settle();
  expect(restarted.snapshot().queue).toHaveLength(0);
  expect(fetch.mock.calls[1][1].body).toEqual(fetch.mock.calls[0][1].body);
});
it('backs off, pauses when disabled, and limits retries after foreground recovery', async () => {
  const { reporter, dispatch } = setup();
  await reporter.configure(true, endpoint);
  fetch.mockResolvedValue({ ok: false });
  dispatch(followUser(4));
  dispatch(followUserSuccess(4));
  await settle();
  await jest.advanceTimersByTimeAsync(4999);
  expect(reporter.snapshot().queue[0].attempts).toBe(1);
  await reporter.configure(false, endpoint);
  foreground('active');
  await jest.advanceTimersByTimeAsync(10000);
  expect(reporter.snapshot().queue[0].attempts).toBe(1);
  await reporter.configure(true, endpoint);
  await settle();
  foreground('active');
  await settle();
  expect(reporter.snapshot().queue[0].attempts).toBe(3);
  await jest.advanceTimersByTimeAsync(150000);
  expect(reporter.snapshot().queue).toEqual([]);
});

it('remembers that an event was given up until the next one arrives', async () => {
  const { reporter, dispatch } = setup();
  await reporter.configure(true, endpoint);
  fetch.mockResolvedValue({ ok: false });
  dispatch(followUser(4));
  dispatch(followUserSuccess(4));
  await jest.advanceTimersByTimeAsync(5000);
  expect(reporter.snapshot().failed).toBeFalsy();
  await jest.advanceTimersByTimeAsync(300000);
  expect(reporter.snapshot().queue).toEqual([]);
  expect(reporter.snapshot().failed).toBe(true);
  expect(JSON.parse(data).failed).toBe(true);

  fetch.mockResolvedValue({ ok: true });
  dispatch(followUser(4));
  dispatch(followUserSuccess(4));
  await settle();
  expect(reporter.snapshot().failed).toBe(false);
});

it('keeps events through a long offline period without consuming attempts', async () => {
  const { reporter, dispatch } = setup();
  await reporter.configure(true, endpoint);
  network({ isConnected: false });
  dispatch(followUser(4));
  dispatch(followUserSuccess(4));
  await jest.advanceTimersByTimeAsync(86400000);
  expect(reporter.snapshot().queue[0].attempts).toBe(0);
  expect(fetch).not.toHaveBeenCalled();
  network({ isConnected: true });
  await settle();
  expect(reporter.snapshot().queue).toEqual([]);
});

it('does not report changing a follow known only from the profile', async () => {
  const { reporter, dispatch } = setup();
  await reporter.configure(true, `${endpoint}/`, 'fixture');
  dispatch(followUser(5, 'PRIVATE'));
  dispatch(followUserSuccess(5));
  await settle();
  expect(fetch).not.toHaveBeenCalled();
  dispatch(followUser(6));
  dispatch(followUserSuccess(6));
  await settle();
  expect(fetch).toHaveBeenCalledTimes(1);
});
