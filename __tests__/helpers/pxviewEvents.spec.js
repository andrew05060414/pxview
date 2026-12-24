import { NativeModules } from 'react-native';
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
import { AUTH_LOGIN, AUTH_LOGOUT } from '../../src/common/constants/actionTypes';

// Model a person accepting each separately displayed prompt, not an internal bypass.
async function configureConfirmed(r, enabled, url, secret, choice = 'send') {
  let decision;
  for (let step = 0; step < 3; step += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      return await r.configure(enabled, url, secret, decision);
    } catch (e) {
      if (!e.preview) throw e;
      if (e.message === 'queue') decision = { preview: e.preview, choice };
      else if (e.message === 'confirmHttp')
        decision = { preview: e.preview, allowHttp: true };
      else throw e;
    }
  }
  throw new Error('Unexpected confirmation loop');
}

const endpoint = 'https://pxread.example:18000';
const original = global.fetch;
let data, network, foreground, post, cancel, tokens;
const settle = async () => {
  await jest.advanceTimersByTimeAsync(0);
};
function setup() {
  const reporter = createReporter();
  let failingWrites = 0;
  reporter.start(
    {
      getItem: async () => data,
      setItem: async (_, value) => {
        if (failingWrites > 0) {
          failingWrites -= 1;
          throw new Error('disk full');
        }
        data = value;
      },
    },
    {
      write: async (url, token) => {
        tokens = { [url]: token };
      },
      read: async (url) => {
        if (!tokens[url]) throw new Error('Missing PXRead token');
        return tokens[url];
      },
    },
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
  const failNextWrite = (count = 1) => {
    failingWrites = count;
  };
  return { reporter, dispatch, failNextWrite };
}
beforeEach(() => {
  jest.useFakeTimers();
  data = null;
  tokens = {};
  post = jest.fn().mockResolvedValue(200);
  cancel = jest.fn();
  NativeModules.PXEventTransport = { post, cancel };
  global.fetch = jest.fn();
});
afterEach(() => {
  const fetched = fetch.mock.calls;
  global.fetch = original;
  delete NativeModules.PXEventTransport;
  // React Native's fetch follows redirects, so no event may ever use it.
  expect(fetched).toEqual([]);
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
  expect(post).not.toHaveBeenCalled();
  dispatch(bookmarkNovelSuccess(1));
  dispatch(bookmarkIllust(3));
  dispatch(bookmarkIllustSuccess(3));
  dispatch(followUser(4));
  dispatch(followUserSuccess(4));
  await settle();
  expect(
    post.mock.calls.map(([url, token, body]) => {
      expect(url).toBe(endpoint + '/api/events/pxview');
      expect(token).toBe('fixture');
      return JSON.parse(body);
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
  expect(post).not.toHaveBeenCalled();
  post.mockRejectedValueOnce(new Error('offline'));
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
  expect(post.mock.calls[1][2]).toEqual(post.mock.calls[0][2]);
});
it('backs off, pauses when disabled, and limits retries after foreground recovery', async () => {
  const { reporter, dispatch } = setup();
  await reporter.configure(true, endpoint);
  post.mockResolvedValue(500);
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
  post.mockResolvedValue(500);
  dispatch(followUser(4));
  dispatch(followUserSuccess(4));
  await jest.advanceTimersByTimeAsync(5000);
  expect(reporter.snapshot().failed).toBeFalsy();
  await jest.advanceTimersByTimeAsync(300000);
  expect(reporter.snapshot().queue).toEqual([]);
  expect(reporter.snapshot().failed).toBe(true);
  expect(JSON.parse(data).failed).toBe(true);

  post.mockResolvedValue(200);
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
  expect(post).not.toHaveBeenCalled();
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
  expect(post).not.toHaveBeenCalled();
  dispatch(followUser(6));
  dispatch(followUserSuccess(6));
  await settle();
  expect(post).toHaveBeenCalledTimes(1);
});

it.each([
  'https://[fd00::5]:18000',
  'http://[fd00::5]:18000',
  'HTTP://192.168.1.2',
  'http://192.168.1.5:18000',
  'http://nas.local/pxread',
])('sends events to %s', async (address) => {
  const { reporter, dispatch } = setup();
  await configureConfirmed(reporter, true, address, 'fixture');
  dispatch(followUser(4));
  dispatch(followUserSuccess(4));
  await settle();
  expect(post.mock.calls.map(([url]) => url)).toEqual([
    `${address}/api/events/pxview`,
  ]);
  expect(post.mock.calls[0][1]).toBe('fixture');
  expect(reporter.snapshot().queue).toEqual([]);
});

describe('transport safety', () => {
  const url = endpoint + '/api/events/pxview';
  const event = {
    type: 'bookmark_novel',
    item_id: 1,
    author_id: 9,
    bookmark_type: 'private',
  };
  // What an older version may have left behind on the device.
  const saved = (address) => {
    data = JSON.stringify({
      enabled: true,
      endpoint: address,
      hasToken: true,
      queue: [
        { event, attempts: 5, due: 0 },
        { event: { ...event, item_id: 2 }, attempts: 0, due: 0 },
      ],
    });
    tokens = { [address]: 'fixture' };
  };
  const ids = (reporter) =>
    reporter
      .snapshot()
      .queue.map((row) => row.event.item_id)
      .sort();

  it.each([
    'http://pxread.example:18000',
    'HTTP://203.0.113.5',
    'http://192.168.1.5@pxread.example',
    'http://192.168.1.5.pxread.example',
    'http://192.168.1.5:99999',
    'https://',
    'pxread.example',
    'https://user@pxread.example',
    'https://pxread.example/?a',
    '',
  ])('refuses to save %s', async (address) => {
    const { reporter } = setup();
    await expect(reporter.configure(true, address, 'fixture')).rejects.toThrow(
      'URL',
    );
    expect(tokens).toEqual({});
    expect(data).toBeNull();
  });

  it('holds everything queued for a saved http address of a public host', async () => {
    saved('http://pxread.example:18000');
    const { reporter, dispatch } = setup();
    await settle();
    dispatch(followUser(4));
    dispatch(followUserSuccess(4));
    foreground('active');
    reporter.retry();
    await jest.advanceTimersByTimeAsync(86400000);
    expect(post).not.toHaveBeenCalled();
    expect(ids(reporter)).toEqual([1, 2, 4]);
    expect(JSON.parse(data).queue).toHaveLength(3);
    // Turning it off must keep working, turning it back on must not.
    await reporter.configure(false, 'http://pxread.example:18000');
    await expect(
      reporter.configure(true, 'http://pxread.example:18000'),
    ).rejects.toThrow('URL');
    expect(ids(reporter)).toEqual([1, 2, 4]);
  });

  it('sends the held events once the user moves the same host to HTTPS', async () => {
    saved('http://pxread.example:8080');
    const { reporter } = setup();
    await settle();
    // Another host does not get the token of this one.
    await expect(
      reporter.configure(true, 'https://other.example:18000'),
    ).rejects.toThrow('Token');
    await expect(
      reporter.configure(true, 'https://pxread.example.evil.test'),
    ).rejects.toThrow('Token');
    await expect(reporter.configure(false, '')).rejects.toThrow('queue');
    expect(ids(reporter)).toEqual([1, 2]);
    expect(post).not.toHaveBeenCalled();

    // Attempts used up on the old address must not cost an event its place.
    post.mockResolvedValueOnce(502);
    await expect(reporter.configure(true, endpoint)).rejects.toThrow('Token');
    await configureConfirmed(reporter, true, endpoint, 'fixture-reentered');
    await jest.advanceTimersByTimeAsync(5000);
    expect(post.mock.calls.map((call) => call.slice(0, 2))).toEqual(
      Array(3).fill([url, 'fixture-reentered']),
    );
    expect(ids(reporter)).toEqual([]);
    expect(tokens).toEqual({ [endpoint]: 'fixture-reentered' });
  });

  // The router gave the server a new address, or the user made a typo.
  describe.each([
    ['held', 'http://pxread.example:8080', 'https://pxread.example'],
    ['that never answers', 'http://192.168.1.5:80', 'http://192.168.1.5:81/a'],
    ['with no such port', 'https://pxread.example:99999', endpoint],
  ])('events for an address %s', (_name, old, corrected) => {
    const local = 'http://192.168.1.6:18000';
    let reporter;

    beforeEach(async () => {
      saved(old);
      post.mockRejectedValue(new Error('No answer'));
      ({ reporter } = setup());
      await jest.advanceTimersByTimeAsync(86400000);
      expect(ids(reporter)).toEqual([1, 2]);
      expect(post.mock.calls.every(([to]) => to.startsWith(old))).toBe(true);
      post.mockReset().mockResolvedValue(200);
    });

    it('do not go to another host by themselves', async () => {
      await expect(reporter.configure(true, local)).rejects.toThrow('Token');
      await expect(
        reporter.configure(true, local, undefined, 'send'),
      ).rejects.toThrow('staleDecision');
      await expect(reporter.configure(true, local, 'other')).rejects.toThrow(
        'queue',
      );
      await expect(reporter.configure(false, '')).rejects.toThrow('queue');
      await expect(
        reporter.configure(false, '', undefined, 'send'),
      ).rejects.toThrow('staleDecision');
      expect(reporter.snapshot().endpoint).toBe(old);
      expect(ids(reporter)).toEqual([1, 2]);
      expect(tokens).toEqual({ [old]: 'fixture' });
      expect(post).not.toHaveBeenCalled();
    });

    it.each(['other', ''])(
      'go to another host when the user wants that, with the token "%s"',
      async (secret) => {
        await configureConfirmed(reporter, true, local, secret, 'send');
        await settle();
        expect(post.mock.calls.map((call) => call.slice(0, 2))).toEqual(
          Array(2).fill([`${local}/api/events/pxview`, secret]),
        );
        expect(ids(reporter)).toEqual([]);
      },
    );

    it.each([local, ''])(
      'are dropped when the user wants that, for the new address "%s"',
      async (address) => {
        await configureConfirmed(reporter, !!address, address, '', 'discard');
        await jest.advanceTimersByTimeAsync(3600000);
        expect(ids(reporter)).toEqual([]);
        expect(JSON.parse(data)).toMatchObject({ endpoint: address, queue: [] });
        expect(post).not.toHaveBeenCalled();
      },
    );

    it('requires a fresh credential decision when the scheme or port changes', async () => {
      await expect(reporter.configure(true, corrected)).rejects.toThrow('Token');
      await configureConfirmed(reporter, true, corrected, 'fixture-new');
      await settle();
      expect(post.mock.calls.map((call) => call.slice(0, 2))).toEqual(
        Array(2).fill([`${corrected}/api/events/pxview`, 'fixture-new']),
      );
      expect(ids(reporter)).toEqual([]);
    });
  });

  // The user may not see that the token goes out unencrypted from then on.
  it('sends nothing over http that was meant for https without asking', async () => {
    const http = 'http://nas.local:8080';
    saved('https://nas.local');
    post.mockResolvedValue(307);
    const { reporter } = setup();
    await settle();
    await expect(reporter.configure(true, http)).rejects.toThrow('Token');
    await expect(reporter.configure(true, http, 'fixture')).rejects.toThrow(
      'queue',
    );
    expect(post.mock.calls.every(([to]) => to.startsWith('https:'))).toBe(true);
    expect(ids(reporter)).toEqual([1, 2]);

    post.mockReset().mockResolvedValue(200);
    await configureConfirmed(reporter, true, http, 'fixture');
    await settle();
    expect(post).toHaveBeenCalledTimes(2);
    expect(ids(reporter)).toEqual([]);
    // A scheme/port change is a different origin even when moving to HTTPS.
    await expect(
      reporter.configure(true, 'https://nas.local'),
    ).rejects.toThrow('Token');
    await reporter.configure(true, 'https://nas.local', 'https-fixture');
    expect(tokens).toEqual({ 'https://nas.local': 'https-fixture' });
  });

  it('holds legacy local HTTP across retries until a separately approved address is saved', async () => {
    const address = 'http://192.168.1.5:18000';
    saved(address);
    const { reporter } = setup();
    await settle();
    foreground('active');
    network({ isConnected: false });
    network({ isConnected: true });
    reporter.retry();
    await settle();
    expect(post).not.toHaveBeenCalled();
    expect(ids(reporter)).toEqual([1, 2]);
    await expect(reporter.configure(true, address)).rejects.toThrow('confirmHttp');
    network({ isConnected: false });
    await configureConfirmed(reporter, true, address);
    expect(JSON.parse(data).httpConsentOrigin).toBe(address);
    const restarted = setup().reporter;
    await settle();
    expect(ids(restarted)).toEqual([]);
    expect(post.mock.calls.map(([target]) => target)).toEqual(
      Array(2).fill(address + '/api/events/pxview'),
    );
  });

  it.each(['send', 'discard'])('rejects a stale %s after the second prompt', async (choice) => {
    const destination = 'http://nas.local';
    saved('http://old.example');
    const { reporter } = setup();
    await settle();
    const first = await reporter.configure(true, destination, '').catch((e) => e);
    expect(first.message).toBe('queue');
    const second = await reporter.configure(true, destination, '', {
      preview: first.preview, choice, allowHttp: true,
    }).catch((e) => e);
    expect(second.message).toBe('confirmHttp');
    reporter.enqueue({ ...event, item_id: 3 });
    await settle();
    await expect(reporter.configure(true, destination, '', {
      preview: second.preview, allowHttp: true,
    })).rejects.toThrow('staleDecision');
    expect(ids(reporter)).toEqual([1, 2, 3]);
    expect(reporter.snapshot().endpoint).toBe('http://old.example');
    expect(post).not.toHaveBeenCalled();
  });

  it('keeps credentials and queued events on a same-origin path or default port change', async () => {
    saved('https://pxread.example');
    post.mockResolvedValue(307);
    const { reporter } = setup();
    await settle();
    post.mockReset().mockResolvedValue(200);
    const corrected = 'https://pxread.example:443/base';
    await reporter.configure(true, corrected);
    await settle();
    expect(post.mock.calls.map((call) => call.slice(0, 2))).toEqual(
      Array(2).fill([corrected + '/api/events/pxview', 'fixture']),
    );
    expect(ids(reporter)).toEqual([]);
  });

  it('keeps a distinct port held until its credential and queue decisions are explicit', async () => {
    saved('https://pxread.example:18000');
    post.mockResolvedValue(307);
    const { reporter } = setup();
    await settle();
    post.mockReset().mockResolvedValue(200);
    const destination = 'https://pxread.example:18001';
    await expect(reporter.configure(true, destination)).rejects.toThrow('Token');
    await expect(
      reporter.configure(true, destination, 'fixture-new'),
    ).rejects.toThrow('queue');
    expect(ids(reporter)).toEqual([1, 2]);
    expect(post).not.toHaveBeenCalled();
    await configureConfirmed(reporter, true, destination, 'fixture-new');
    await settle();
    expect(post.mock.calls.map((call) => call.slice(0, 2))).toEqual(
      Array(2).fill([destination + '/api/events/pxview', 'fixture-new']),
    );
    expect(ids(reporter)).toEqual([]);
  });

  it('does not accept a confirmation if the intended token or destination changed', async () => {
    saved('http://nas.local');
    const { reporter } = setup();
    await settle();
    const address = 'http://nas.local:81';
    const prompt = await reporter.configure(true, address, 'fixture-new').catch((e) => e);
    expect(prompt.message).toBe('queue');
    await expect(reporter.configure(true, address, '', {
      preview: prompt.preview, choice: 'send',
    })).rejects.toThrow('staleDecision');
    await expect(reporter.configure(true, 'http://nas.local:82', 'fixture-new', {
      preview: prompt.preview, choice: 'send',
    })).rejects.toThrow('staleDecision');
    expect(ids(reporter)).toEqual([1, 2]);
    expect(post).not.toHaveBeenCalled();
  });

  it('asks for the token of another host also when nothing waits', async () => {
    const { reporter } = setup();
    await reporter.configure(true, endpoint, 'fixture');
    await reporter.configure(true, `${endpoint}/base`);
    expect(tokens).toEqual({ [`${endpoint}/base`]: 'fixture' });
    await expect(
      reporter.configure(true, 'https://other.example'),
    ).rejects.toThrow('Token');
    await reporter.configure(true, 'https://other.example', '');
    expect(reporter.snapshot().hasToken).toBe(false);
  });

  // An http header cannot carry it, so the native module would never send it.
  it('takes a token without the line break of a terminal, and no other text', async () => {
    const { reporter } = setup();
    await reporter.configure(true, endpoint, ' to ken\n');
    expect(tokens).toEqual({ [endpoint]: 'to ken' });
    for (const secret of ['令牌', 'to\nken', 'to\u200bken']) {
      // eslint-disable-next-line no-await-in-loop
      await expect(
        reporter.configure(true, endpoint, secret),
      ).rejects.toThrow('TokenText');
    }
    expect(tokens).toEqual({ [endpoint]: 'to ken' });
  });

  it('sends with a token that was saved with a line break', async () => {
    saved(endpoint);
    tokens = { [endpoint]: 'fixture\n' };
    const { reporter } = setup();
    await settle();
    expect(post.mock.calls.map(([, token]) => token)).toEqual([
      'fixture',
      'fixture',
    ]);
    expect(ids(reporter)).toEqual([]);
  });

  it('sends an event that could not be saved', async () => {
    const { reporter, failNextWrite } = setup();
    await reporter.configure(true, endpoint);
    failNextWrite();
    reporter.enqueue(event);
    await settle();
    expect(post).toHaveBeenCalledTimes(1);
    expect(ids(reporter)).toEqual([]);
    expect(JSON.parse(data).queue).toEqual([]);
  });

  it('still tells about events given up while the user was asked', async () => {
    const { reporter } = setup();
    await reporter.configure(true, endpoint);
    post.mockResolvedValue(503);
    reporter.enqueue(event);
    await settle();
    const other = 'https://other.example';
    const prompt = await reporter.configure(true, other).catch((err) => err);
    expect(prompt.message).toBe('queue');
    await jest.advanceTimersByTimeAsync(600000);
    expect(ids(reporter)).toEqual([]);
    await expect(reporter.configure(true, other, undefined, {
      preview: prompt.preview, choice: 'send',
    })).rejects.toThrow('staleDecision');
    await reporter.configure(true, other);
    expect(reporter.snapshot()).toMatchObject({ endpoint: other, failed: true });
    await reporter.configure(true, other);
    expect(reporter.snapshot().failed).toBe(false);
  });

  it('goes on after a result could not be saved', async () => {
    saved(endpoint);
    const { reporter, failNextWrite } = setup();
    failNextWrite();
    await settle();
    expect(post).toHaveBeenCalledTimes(2);
    expect(ids(reporter)).toEqual([]);
    expect(JSON.parse(data).queue).toEqual([]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('sends each event once while nothing can be saved', async () => {
    saved(endpoint);
    const { reporter, failNextWrite } = setup();
    failNextWrite(Infinity);
    await jest.advanceTimersByTimeAsync(3600000);
    expect(post).toHaveBeenCalledTimes(2);
    expect(ids(reporter)).toEqual([]);
  });

  it('gives up a refused event while nothing can be saved', async () => {
    saved(endpoint);
    post.mockResolvedValue(500);
    const { reporter, failNextWrite } = setup();
    failNextWrite(Infinity);
    await jest.advanceTimersByTimeAsync(3600000);
    expect(post).toHaveBeenCalledTimes(12);
    expect(ids(reporter)).toEqual([]);
    expect(reporter.snapshot().failed).toBe(true);
  });

  it.each([301, 302, 303, 307, 308])(
    'keeps an event answered with a %i and never contacts another address',
    async (status) => {
      saved(endpoint);
      post.mockResolvedValue(status);
      const { reporter } = setup();
      await jest.advanceTimersByTimeAsync(3600000);
      expect(post.mock.calls.length).toBeGreaterThan(12);
      expect(post.mock.calls.every(([target]) => target === url)).toBe(true);
      expect(ids(reporter)).toEqual([1, 2]);
      expect(reporter.snapshot().redirected).toBe(true);
      // Correcting the path needs no question on the same origin only.
      await expect(
        reporter.configure(true, 'https://other.example', 'other'),
      ).rejects.toThrow('queue');
      post.mockResolvedValue(200);
      await expect(reporter.configure(true, 'https://pxread.example/base'))
        .rejects.toThrow('Token');
      await reporter.configure(true, endpoint + '/base');
      await settle();
      expect(ids(reporter)).toEqual([]);
      expect(reporter.snapshot().redirected).toBe(false);
    },
  );

  it('keeps events while no secure connection can be made', async () => {
    saved(endpoint);
    post.mockRejectedValue(new Error('certificate'));
    const { reporter } = setup();
    await jest.advanceTimersByTimeAsync(3600000);
    expect(ids(reporter)).toEqual([1, 2]);
  });

  it.each([0, 307])(
    'backs off on %i without spending explicit rejection retries, even after restart',
    async (heldStatus) => {
      const { reporter } = setup();
      await reporter.configure(true, endpoint);
      post.mockResolvedValue(heldStatus);
      reporter.enqueue(event);
      await settle();
      for (let i = 1; i < 6; i++) {
        reporter.retry();
        await settle();
      }
      const held = reporter.snapshot().queue[0];
      expect(held).toMatchObject({ event, attempts: 5, rejections: 0 });
      expect(held.due - Date.now()).toBe(160000);

      // A restart must not reinterpret the capped backoff as HTTP rejections.
      jest.clearAllTimers();
      const restarted = setup().reporter;
      await settle();
      post.mockResolvedValue(503);
      for (let count = 1; count <= 5; count++) {
        restarted.retry();
        await settle();
        expect(restarted.snapshot().queue[0]).toMatchObject({
          event,
          rejections: count,
        });
      }
      // An intervening transport failure must not reset the rejection budget.
      post.mockResolvedValueOnce(heldStatus);
      restarted.retry();
      await settle();
      expect(JSON.parse(data).queue[0].rejections).toBe(5);
      restarted.retry();
      await settle();
      expect(restarted.snapshot().queue).toEqual([]);
    },
  );

  it('preserves an ambiguous legacy row on its first explicit rejection', async () => {
    data = JSON.stringify({
      enabled: true,
      endpoint,
      queue: [{ event, attempts: 5, due: 0 }],
    });
    post.mockResolvedValue(503);
    const { reporter } = setup();
    await settle();
    expect(JSON.parse(data).queue[0]).toMatchObject({
      event,
      attempts: 5,
      rejections: 1,
    });
    post.mockResolvedValue(200);
    reporter.retry();
    await settle();
    expect(reporter.snapshot().queue).toEqual([]);
  });

  it('resets both counters after an explicit same-host HTTPS migration', async () => {
    data = JSON.stringify({
      enabled: true,
      endpoint: 'http://pxread.example:8080',
      queue: [{ event, attempts: 5, rejections: 5, due: Date.now() + 160000 }],
    });
    post.mockResolvedValue(503);
    const { reporter } = setup();
    await settle();
    await configureConfirmed(reporter, true, endpoint);
    await settle();
    const row = reporter.snapshot().queue[0];
    expect(row).toMatchObject({ event, attempts: 1, rejections: 1 });
    expect(row.due - Date.now()).toBe(5000);
  });

  it('keeps events when the native transport is missing', async () => {
    saved(endpoint);
    delete NativeModules.PXEventTransport;
    const { reporter } = setup();
    await jest.advanceTimersByTimeAsync(3600000);
    expect(ids(reporter)).toEqual([1, 2]);
  });

  it('cancels the request in flight when turned off and keeps the event', async () => {
    let fail;
    post.mockReturnValue(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    cancel.mockImplementation(() => fail(new Error('cancelled')));
    const { reporter, dispatch } = setup();
    await reporter.configure(true, endpoint);
    dispatch(followUser(4));
    dispatch(followUserSuccess(4));
    await settle();
    await reporter.configure(false, endpoint);
    await settle();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(reporter.snapshot().queue[0].attempts).toBe(0);
  });

  it('does not report a bookmark of the previous account after a logout', async () => {
    const { reporter, dispatch } = setup();
    await reporter.configure(true, endpoint, 'fixture');
    dispatch(bookmarkNovel(1, 'PRIVATE'));
    dispatch({ type: AUTH_LOGOUT.SUCCESS });
    dispatch(bookmarkNovelSuccess(1));
    await settle();
    expect(post).not.toHaveBeenCalled();
    expect(ids(reporter)).toEqual([]);
  });
});


describe('event middleware account boundaries', () => {
  const harness = () => {
    const reporter = { enqueue: jest.fn() };
    let state = {
      auth: { user: { id: 1 } },
      entities: {
        flagSync: { epoch: 1 },
        novels: { 1: { user: 9, title: 'Account A private title', tags: ['A'] } },
      },
    };
    // Redux middleware sees the previous state at login. The reducer advances
    // the epoch and swaps account-relative fields before later actions arrive.
    const next = jest.fn((action) => {
      if (action.type === AUTH_LOGIN.SUCCESS &&
          action.payload.user.id !== state.auth.user.id) {
        state = {
          auth: { user: action.payload.user },
          entities: {
            flagSync: { epoch: state.entities.flagSync.epoch + 1 },
            novels: { 1: { user: 9, title: 'Account B title', tags: ['B'] } },
          },
        };
      }
      return action;
    });
    const dispatch = eventMiddleware(reporter)({ getState: () => state })(next);
    const login = (id) => dispatch({ type: AUTH_LOGIN.SUCCESS, payload: { user: { id } } });
    const epoch = () => state.entities.flagSync.epoch;
    return { reporter, dispatch, login, epoch, next };
  };

  it('clears pending metadata when an account changes without logout', () => {
    const { reporter, dispatch, login, epoch, next } = harness();
    const first = bookmarkNovel(1, 'PRIVATE');
    dispatch(first);
    const old = epoch();
    login(2);
    expect(epoch()).toBe(old + 1);
    const answer = {
      ...bookmarkNovelSuccess(1),
      meta: { request: first, entityRequest: { epoch: old, revision: 0 } },
    };
    expect(dispatch(answer)).toBe(answer);
    expect(next).toHaveBeenLastCalledWith(answer);
    expect(reporter.enqueue).not.toHaveBeenCalled();
    // Even an older untagged action cannot recover the cleared A metadata.
    dispatch(bookmarkNovelSuccess(1));
    expect(reporter.enqueue).not.toHaveBeenCalled();
  });

  it('stale success or failure cannot consume a new account bookmark with the same ID', () => {
    const { reporter, dispatch, login, epoch } = harness();
    dispatch(bookmarkNovel(1));
    const oldEpoch = epoch();
    login(2);
    const second = bookmarkNovel(1);
    dispatch(second);
    // A reply without a matching request object still carries the old epoch;
    // it must not match the new account's pending event by item ID.
    for (const answer of [bookmarkNovelFailure(1), bookmarkNovelSuccess(1)]) {
      dispatch({ ...answer, meta: { entityRequest: { epoch: oldEpoch, revision: 0 } } });
    }
    expect(reporter.enqueue).not.toHaveBeenCalled();
    dispatch({
      ...bookmarkNovelSuccess(1),
      meta: { request: second, entityRequest: { epoch: epoch(), revision: 0 } },
    });
    expect(reporter.enqueue).toHaveBeenCalledTimes(1);
    expect(reporter.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Account B title', tags: ['B'], item_id: 1,
    }));
  });

  it('preserves pending events on same-account login', () => {
    const { reporter, dispatch, login, epoch } = harness();
    const first = bookmarkNovel(1);
    dispatch(first);
    const oldEpoch = epoch();
    login(1);
    expect(epoch()).toBe(oldEpoch);
    dispatch({
      ...bookmarkNovelSuccess(1),
      meta: { request: first, entityRequest: { epoch: oldEpoch, revision: 0 } },
    });
    expect(reporter.enqueue).toHaveBeenCalledTimes(1);
  });
});
