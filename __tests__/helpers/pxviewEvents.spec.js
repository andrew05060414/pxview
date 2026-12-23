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

it.each([
  'http://192.168.1.5:18000',
  'http://nas.local/pxread',
  'http://[fd00::5]:18000',
])('sends events to the local address %s', async (address) => {
  const { reporter, dispatch } = setup();
  await reporter.configure(true, address, 'fixture');
  dispatch(followUser(4));
  dispatch(followUserSuccess(4));
  await settle();
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    `${address}/api/events/pxview`,
  ]);
});

it.each([
  'http://pxread.example:18000',
  'http://192.168.1.5@pxread.example',
  'http://192.168.1.5.pxread.example',
  'https://user@pxread.example',
  'https://pxread.example/?a',
  '',
])('does not accept the address %s', async (address) => {
  const { reporter } = setup();
  await expect(reporter.configure(true, address)).rejects.toThrow('URL');
  expect(data).toBeNull();
});

describe('an http address of a public host saved earlier', () => {
  const address = 'http://pxread.example:18000';
  const event = { type: 'follow_author', item_id: 1 };
  let reporter;

  beforeEach(async () => {
    data = JSON.stringify({
      enabled: true,
      endpoint: address,
      hasToken: true,
      queue: [{ event, attempts: 5, due: 0 }],
    });
    let dispatch;
    ({ reporter, dispatch } = setup());
    dispatch(followUser(4));
    dispatch(followUserSuccess(4));
    foreground('active');
    network({ isConnected: false });
    network({ isConnected: true });
    reporter.retry();
    await jest.advanceTimersByTimeAsync(600000);
  });

  it('gets nothing, and the events wait', () => {
    expect(fetch).not.toHaveBeenCalled();
    expect(JSON.parse(data).queue).toHaveLength(2);
  });

  it('can be switched off, but not on again', async () => {
    await reporter.configure(false, address);
    expect(reporter.snapshot()).toMatchObject({ enabled: false });
    await expect(reporter.configure(true, address)).rejects.toThrow('URL');
    expect(reporter.snapshot().queue).toHaveLength(2);
  });

  it('can be changed to https with the same token and events', async () => {
    // The first answer is an error, an event must survive that.
    fetch.mockResolvedValueOnce({ ok: false });
    await reporter.configure(true, 'https://pxread.example');
    await jest.advanceTimersByTimeAsync(5000);
    expect(reporter.snapshot().queue).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(3);
    fetch.mock.calls.forEach(([url, { headers }]) => {
      expect(url).toBe('https://pxread.example/api/events/pxview');
      expect(headers.Authorization).toBe('Bearer fixture');
    });
  });

  it('can be changed to a local host, which needs its own token', async () => {
    const local = 'http://192.168.1.5:18000';
    await expect(reporter.configure(true, local)).rejects.toThrow('Token');
    await expect(reporter.configure(false, '')).rejects.toThrow('queue');
    expect(reporter.snapshot().endpoint).toBe(address);

    await reporter.configure(true, local, 'other');
    await settle();
    expect(reporter.snapshot().queue).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(2);
    fetch.mock.calls.forEach(([url, { headers }]) => {
      expect(url).toBe(`${local}/api/events/pxview`);
      expect(headers.Authorization).toBe('Bearer other');
    });
  });
});
