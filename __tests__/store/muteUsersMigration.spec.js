// PX-3464: a legacy mute list is imported only when every id in it is proven.
// Until then the list waits as a whole and its raw sources stay.
import {
  addSearchHistory,
  clearSearchHistory,
} from '../../src/common/actions/searchHistory';
import {
  addBrowsingHistoryIllusts,
  clearBrowsingHistoryIllusts,
} from '../../src/common/actions/browsingHistoryIllusts';
import { MUTE_USERS } from '../../src/common/constants/actionTypes';

jest.mock('redux-persist-filesystem-storage', () => ({
  getItem: jest.fn(() => Promise.resolve(null)),
  setItem: jest.fn(() => Promise.resolve()),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({}));
jest.mock('../../src/common/store/appStateEnhancer', () => () => (createStore) =>
  createStore);
jest.mock('react-native-offline', () => ({
  createNetworkMiddleware: () => () => (next) => next,
  reducer: (state = { isConnected: true }) => state,
}));
jest.mock('../../src/common/helpers/i18n', () => ({
  getLanguage: () => 'en',
  setLanguage: () => {},
}));

// eslint-disable-next-line global-require
const configureStore = require('../../src/common/store/configureStore')
  .default;

const V5 = 'persist:root';
const MUTES = 'reduxPersist:muteUsers';
const ENTITIES = 'reduxPersist:entities';
const PENDING = 'pxviewLegacyMigrationPending';
const CONFIRMED = 'pxviewLegacyMigrationConfirmed';

const list = (...items) => JSON.stringify({ items });
const users = (user) =>
  JSON.stringify({ users: { 999: user }, illusts: {}, novels: {} });
const root = (slices) =>
  JSON.stringify({
    ...slices,
    _persist: JSON.stringify({ version: 1, rehydrated: true }),
  });

const mute = (item) => ({ type: MUTE_USERS.ADD, payload: { item } });
const unmute = (id) => ({ type: MUTE_USERS.REMOVE, payload: { id } });
const clearMutes = { type: MUTE_USERS.CLEAR };
const restoreMutes = (...items) => ({
  type: MUTE_USERS.RESTORE,
  payload: { state: { items } },
});

let raw;
let files;
let unreadable;
let unremovable;
let app;

const storageOf = (map) => ({
  getAllKeys: async () => Array.from(map.keys()),
  getItem: async (key) => {
    if (unreadable.has(key) && unreadable.get(key) === map) {
      throw new Error(`EIO ${key}`);
    }
    return map.has(key) ? map.get(key) : null;
  },
  setItem: async (key, value) => {
    map.set(key, value);
  },
  removeItem: async (key) => {
    map.delete(key);
  },
  removeMany: async (keys) => {
    if (unremovable) throw new Error('EIO');
    keys.forEach((key) => map.delete(key));
  },
});

const boot = async () => {
  if (app) app.persistor.pause();
  app = configureStore({
    fileStorage: storageOf(files),
    legacyStorage: storageOf(raw),
    fileSystem: {
      dirs: { DocumentDir: '/docs' },
      exists: async () => files.size > 0,
    },
    runSagas: false,
  });
  await app.persistor.legacyCleanupPromise;
};

const edit = async (...actions) => {
  actions.forEach((action) => app.store.dispatch(action));
  await app.persistor.flush();
};

const saved = (slice) => JSON.parse(JSON.parse(files.get('persist:root'))[slice]);
const searches = () => app.store.getState().searchHistory.items;
const mutedIds = () => {
  const ids = app.store.getState().muteUsers.items.map(({ id }) => String(id));
  expect(saved('muteUsers').items.map(({ id }) => String(id))).toEqual(ids);
  return ids.sort();
};

beforeEach(() => {
  raw = new Map();
  files = new Map();
  unreadable = new Map();
  unremovable = false;
  app = null;
  ['log', 'warn', 'error'].forEach((level) =>
    jest.spyOn(console, level).mockImplementation(() => {}),
  );
});

afterEach(() => {
  app.persistor.pause();
  jest.restoreAllMocks();
});

// Where the list [999] and the user it needs can come from. Each returns a
// function that replaces the user.
const LAYOUTS = {
  'v5 with its own entities': (user) => {
    const write = (value) =>
      raw.set(
        V5,
        root({
          muteUsers: list(999),
          searchHistory: list('old'),
          entities: users(value),
        }),
      );
    write(user);
    return write;
  },
  'v5 next to unmarked v4 entities': (user) => {
    raw.set(V5, root({ muteUsers: list(999), searchHistory: list('old') }));
    raw.set(ENTITIES, users(user));
    return (value) => raw.set(ENTITIES, users(value));
  },
  'v5 next to pending v4 entities': (user) => {
    files.set(PENDING, JSON.stringify([ENTITIES]));
    raw.set(V5, root({ muteUsers: list(999), searchHistory: list('old') }));
    raw.set(ENTITIES, users(user));
    return (value) => raw.set(ENTITIES, users(value));
  },
  'v4 only': (user) => {
    raw.set(MUTES, list(999));
    raw.set('reduxPersist:searchHistory', list('old'));
    raw.set(ENTITIES, users(user));
    return (value) => raw.set(ENTITIES, users(value));
  },
};
const layouts = Object.keys(LAYOUTS);

test.each(layouts)('a matching id becomes the user at once (%s)', async (layout) => {
  LAYOUTS[layout]({ id: 999, name: 'U999' });
  await boot();
  expect(saved('muteUsers').items).toEqual([{ id: 999, name: 'U999' }]);
  expect(raw.has(V5)).toBe(false);
  expect(raw.has(MUTES)).toBe(false);
  await boot();
  expect(mutedIds()).toEqual(['999']);
  expect(raw.size).toBe(0);
});

test.each(
  layouts.flatMap((layout) => [
    [layout, { id: 888 }],
    [layout, { name: 'no id' }],
  ]),
)('an id that is not that of its user waits for a repair (%s, %j)', async (layout, user) => {
  const repair = LAYOUTS[layout](user);
  const sources = Array.from(raw).filter(([key]) => !key.endsWith(':searchHistory'));
  const expectSourcesKept = () =>
    sources.forEach(([key, value]) => expect(raw.get(key)).toBe(value));

  await boot();
  expect(mutedIds()).toEqual([]);
  expect(searches()).toEqual(['old']);
  expectSourcesKept();
  await edit(clearSearchHistory(), addSearchHistory('new'));

  await boot();
  expect(mutedIds()).toEqual([]);
  expectSourcesKept();

  repair({ id: 999, name: 'U999' });
  await boot();
  expect(mutedIds()).toEqual(['999']);
  // The kept source must not bring back what was cleared meanwhile.
  expect(searches()).toEqual(['new']);
  await boot();
  expect(mutedIds()).toEqual(['999']);
  expect(raw.size).toBe(0);
});

test.each(['v5', 'v4'])(
  'browsing history cleared while a list waits stays cleared (%s)',
  async (generation) => {
    const entities = (user) =>
      JSON.stringify({
        users: { 1: { id: 1 }, 999: user },
        illusts: { 101: { id: 101, user: 1 } },
        novels: {},
      });
    const write = (user) => {
      const slices = {
        muteUsers: list(999),
        browsingHistoryIllusts: list(101),
        entities: entities(user),
      };
      if (generation === 'v5') raw.set(V5, root(slices));
      else if (raw.size) raw.set(ENTITIES, slices.entities);
      else {
        Object.keys(slices).forEach((key) =>
          raw.set(`reduxPersist:${key}`, slices[key]),
        );
      }
    };
    const viewed = () => app.store.getState().browsingHistoryIllusts.items;
    write({ id: 888 });
    await boot();
    expect(viewed()).toEqual([101]);
    await edit(clearBrowsingHistoryIllusts());
    await boot();
    expect(viewed()).toEqual([]);
    write({ id: 999 });
    await boot();
    expect(viewed()).toEqual([]);
    expect(mutedIds()).toEqual(['999']);
  },
);

test('a user the app loaded meanwhile under the same key settles the id', async () => {
  LAYOUTS['v5 next to unmarked v4 entities']({ id: 888 });
  await boot();
  await edit(
    {
      type: 'PAGE',
      payload: {
        entities: {
          illusts: { 1: { id: 1, user: 999 } },
          users: { 999: { id: 999, name: 'New' } },
        },
      },
    },
    addBrowsingHistoryIllusts(1),
  );
  await boot();
  expect(saved('muteUsers').items).toEqual([{ id: 999, name: 'New' }]);
});

describe.each([
  ['v5', V5, (value) => root({ muteUsers: value })],
  ['v4', MUTES, (value) => value],
])('a %s list with one bad item', (_name, key, wrap) => {
  test.each([[null], [{ name: 'no id' }], [{ id: ' ' }], [999]])(
    'waits as a whole and keeps its source (%j)',
    async (bad) => {
      const source = wrap(list({ id: 7 }, bad));
      raw.set(key, source);
      await boot();
      expect(mutedIds()).toEqual([]);
      await boot();
      expect(mutedIds()).toEqual([]);
      expect(raw.get(key)).toBe(source);

      raw.set(key, wrap(list({ id: 7 }, { id: 9 })));
      await boot();
      expect(mutedIds()).toEqual(['7', '9']);
      expect(raw.has(key)).toBe(false);
    },
  );
});

test.each([
  [[{ id: 7 }, null], [{ id: 4 }]],
  [[{ id: 7 }], [{ id: 4 }, null]],
])('a bad item in one generation keeps both (v5 %j, v4 %j)', async (v5Items, v4Items) => {
  raw.set(V5, root({ muteUsers: list(...v5Items) }));
  raw.set(MUTES, list(...v4Items));
  files.set(PENDING, JSON.stringify([MUTES]));
  const before = Array.from(raw);
  await boot();
  await boot();
  expect(Array.from(raw)).toEqual(before);
  expect(mutedIds()).toEqual([]);

  raw.set(V5, root({ muteUsers: list({ id: 7 }) }));
  raw.set(MUTES, list({ id: 4 }));
  await boot();
  expect(mutedIds()).toEqual(['4', '7']);
  expect(raw.size).toBe(0);
});

describe('what the user does while a list is outstanding wins over it', () => {
  const EDITS = {
    remove: [[mute({ id: 7 }), unmute(7)], ['999']],
    clear: [[mute({ id: 1 }), clearMutes], []],
    restore: [[restoreMutes({ id: 123 })], ['123']],
  };
  const inV4 = () => {
    raw.set(MUTES, list({ id: 7 }, 999));
    raw.set(ENTITIES, users({ id: 999 }));
  };
  const inV5 = (user) =>
    raw.set(
      V5,
      root({ muteUsers: list({ id: 7 }, 999), entities: users(user) }),
    );
  const failRead = (key) => {
    unreadable.set(key, raw);
    return () => unreadable.delete(key);
  };
  // Each returns what ends the outage.
  const OUTAGES = {
    'an unproven id': () => {
      inV5({ id: 888 });
      return () => inV5({ id: 999 });
    },
    'v5 cannot be read': () => {
      inV5({ id: 999 });
      return failRead(V5);
    },
    'v5 cannot be read, v4 can': () => {
      inV5({ id: 999 });
      raw.set(MUTES, list({ id: 7 }));
      return failRead(V5);
    },
    'the v4 list cannot be read': () => {
      inV4();
      return failRead(MUTES);
    },
    'the v4 users cannot be read': () => {
      inV4();
      return failRead(ENTITIES);
    },
    'the v4 list is corrupt': () => {
      inV4();
      const good = raw.get(MUTES);
      raw.set(MUTES, '{');
      return () => raw.set(MUTES, good);
    },
    'v5 is fine and the v4 list was not looked at yet': () => {
      inV4();
      raw.set(V5, root({ muteUsers: list({ id: 7 }) }));
      return () => {};
    },
  };

  test.each(
    Object.keys(OUTAGES).flatMap((outage) =>
      Object.keys(EDITS).map((name) => [outage, name]),
    ),
  )('%s: %s', async (outage, name) => {
    const [actions, expected] = EDITS[name];
    const recover = OUTAGES[outage]();
    await boot();
    await edit(...actions);
    recover();
    await boot();
    expect(mutedIds()).toEqual(expected);
    await boot();
    expect(mutedIds()).toEqual(expected);
    // Entities that are not saved, as nothing refers to them, keep their key.
    expect(raw.has(V5) || raw.has(MUTES)).toBe(false);
  });
});

test('a user unmuted after the import stays so when the cleanup was interrupted', async () => {
  const repair = LAYOUTS['v4 only']({ id: 888 });
  await boot();
  repair({ id: 999 });
  unremovable = true;
  await boot();
  expect(mutedIds()).toEqual(['999']);
  await edit(unmute(999));
  await boot();
  expect(mutedIds()).toEqual([]);
  unremovable = false;
  await boot();
  expect(mutedIds()).toEqual([]);
  expect(raw.size).toBe(0);
});

describe('an old confirmation is no proof while the key is also pending', () => {
  const receipts = [
    ['exact', [MUTES, ENTITIES], [MUTES, ENTITIES]],
    ['prefix confirmed', [MUTES, ENTITIES], ['reduxPersist:']],
    ['prefix pending', ['reduxPersist:'], [MUTES, ENTITIES]],
  ];

  test.each(receipts)('without a saved state (%s)', async (_name, pending, confirmed) => {
    raw.set(V5, root({ muteUsers: list({ id: 7 }) }));
    raw.set(MUTES, list({ id: 'four' }, 999));
    raw.set(ENTITIES, users({ id: 888 }));
    files.set(PENDING, JSON.stringify(pending));
    files.set(CONFIRMED, JSON.stringify(confirmed));
    const before = Array.from(raw);
    await boot();
    await boot();
    expect(Array.from(raw)).toEqual(before);
    raw.set(ENTITIES, users({ id: 999 }));
    await boot();
    expect(mutedIds()).toEqual(['7', '999', 'four']);
    await boot();
    expect(raw.size).toBe(0);
  });

  test.each(receipts)(
    'next to a saved state it keeps what that lacks and does not import it (%s)',
    async (_name, pending, confirmed) => {
      raw.set(MUTES, list(999));
      raw.set(ENTITIES, users({ id: 999 }));
      files.set('persist:root', root({ muteUsers: list(), searchHistory: list() }));
      files.set(PENDING, JSON.stringify(pending));
      files.set(CONFIRMED, JSON.stringify(confirmed));
      const before = Array.from(raw);
      await boot();
      await boot();
      expect(mutedIds()).toEqual([]);
      expect(Array.from(raw)).toEqual(before);
    },
  );

  test('and the cleanup is finished when the saved state has every user', async () => {
    raw.set(MUTES, list({ id: 7 }));
    files.set('persist:root', root({ muteUsers: list({ id: 7 }) }));
    files.set(PENDING, JSON.stringify([MUTES]));
    files.set(CONFIRMED, JSON.stringify([MUTES]));
    await boot();
    expect(mutedIds()).toEqual(['7']);
    expect(raw.size).toBe(0);
  });
});

test('while the pending record cannot be read, nothing is saved or deleted', async () => {
  LAYOUTS['v4 only']({ id: 888 });
  files.set(PENDING, JSON.stringify([MUTES]));
  files.set(CONFIRMED, JSON.stringify([MUTES, ENTITIES]));
  const before = Array.from(raw);
  unreadable.set(PENDING, files);
  await boot();
  await edit(clearSearchHistory(), addSearchHistory('new')).catch(() => {});
  expect(Array.from(raw)).toEqual(before);
  expect(files.has('persist:root')).toBe(false);

  unreadable.clear();
  raw.set(ENTITIES, users({ id: 999 }));
  await boot();
  expect(mutedIds()).toEqual(['999']);
  expect(searches()).toEqual(['old']);
});

test('a corrupt pending record does not stop the app from saving', async () => {
  LAYOUTS['v4 only']({ id: 888 });
  files.set(PENDING, '{');
  const before = Array.from(raw);
  await boot();
  await edit(addSearchHistory('new'));
  expect(saved('searchHistory').items).toEqual(['new', 'old']);
  expect(Array.from(raw)).toEqual(before);
});
