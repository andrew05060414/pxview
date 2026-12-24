// Regression tests for PX-2581 / weekly review PX-2420: a legacy key whose read
// fails during the AsyncStorage -> file storage migration must be kept, and a
// later launch must retry it instead of deleting it as "already migrated".
import {
  LEGACY_BASELINE_KEY,
  LEGACY_PENDING_KEY,
} from '../../src/common/store/getStoredStateMigrateToFileSystemStorage';
import {
  addSearchHistory,
  clearSearchHistory,
} from '../../src/common/actions/searchHistory';
import {
  addBrowsingHistoryIllusts,
  clearBrowsingHistoryIllusts,
} from '../../src/common/actions/browsingHistoryIllusts';
import {
  getBrowsingHistoryIllustsItems,
  getBrowsingHistoryNovelsItems,
} from '../../src/common/selectors';
import { setProperties as setNovelSettings } from '../../src/common/actions/novelSettings';
import { setInitialRoute } from '../../src/common/actions/initialScreenSettings';
import { SCREENS } from '../../src/common/constants';
import { refreshAccessTokenSuccess } from '../../src/common/actions/auth';
import { AUTH_LOGIN, AUTH_LOGOUT } from '../../src/common/constants/actionTypes';

jest.mock('redux-persist-filesystem-storage', () => ({
  getItem: jest.fn(() => Promise.resolve(null)),
  setItem: jest.fn(() => Promise.resolve()),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getAllKeys: jest.fn(() => Promise.resolve([])),
  getItem: jest.fn(() => Promise.resolve(null)),
  setItem: jest.fn(() => Promise.resolve()),
  removeItem: jest.fn(() => Promise.resolve()),
  removeMany: jest.fn(() => Promise.resolve()),
}));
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

const createInMemoryKv = (initialEntries = []) => {
  const map = new Map(initialEntries);
  return {
    map,
    getAllKeys: jest.fn(() => Promise.resolve(Array.from(map.keys()))),
    getItem: jest.fn((key) =>
      Promise.resolve(map.has(key) ? map.get(key) : null),
    ),
    setItem: jest.fn((key, val) => {
      map.set(key, val);
      return Promise.resolve();
    }),
    removeMany: jest.fn((keys) => {
      keys.forEach((k) => map.delete(k));
      return Promise.resolve();
    }),
    removeItem: jest.fn((key) => {
      map.delete(key);
      return Promise.resolve();
    }),
  };
};

// The real persistStore directory exists once anything was written to it.
const createFakeFs = (fileMap) => ({
  dirs: { DocumentDir: '/mock/docs' },
  exists: jest.fn(async () => fileMap.size > 0),
});

// Make `getItem(failingKey)` reject the first `times` calls.
const failReads = (storage, failingKey, times = 1) => {
  let remaining = times;
  storage.getItem = jest.fn(async (key) => {
    if (key === failingKey && remaining > 0) {
      remaining -= 1;
      throw new Error('simulated read error');
    }
    return storage.map.has(key) ? storage.map.get(key) : null;
  });
  return () => times - remaining;
};

const restoreReads = (storage) => {
  storage.getItem = jest.fn((key) =>
    Promise.resolve(storage.map.has(key) ? storage.map.get(key) : null),
  );
};

const boot = async ({ fileStorage, legacyStorage }) => {
  const app = configureStore({
    fileStorage,
    legacyStorage,
    fileSystem: createFakeFs(fileStorage.map),
    runSagas: false,
  });
  await app.persistor.legacyCleanupPromise;
  app.persistor.pause();
  return app;
};

const pendingRecord = (fileStorage) =>
  fileStorage.map.has(LEGACY_PENDING_KEY)
    ? JSON.parse(fileStorage.map.get(LEGACY_PENDING_KEY))
    : null;

let warnSpy;
beforeEach(() => {
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warnSpy.mockRestore();
});

describe('legacy migration with a failed key read', () => {
  const legacyEntries = () => [
    ['reduxPersist:highlightTags', JSON.stringify({ items: ['saved tag'] })],
    ['reduxPersist:searchHistory', JSON.stringify({ items: ['my saved query'] })],
  ];

  test('PX-2420 repro: keeps the legacy key whose read failed once', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv(legacyEntries());
    const failedCount = failReads(legacyStorage, 'reduxPersist:searchHistory');

    const { store } = await boot({ fileStorage, legacyStorage });

    expect(failedCount()).toBe(1);
    expect(store.getState().highlightTags.items).toEqual(['saved tag']);
    expect(store.getState().searchHistory.items).toEqual([]);
    expect(legacyStorage.map.has('reduxPersist:searchHistory')).toBe(true);
    // The key that was read and verified is migrated and cleaned as before.
    expect(legacyStorage.map.has('reduxPersist:highlightTags')).toBe(false);
    expect(pendingRecord(fileStorage)).toEqual(['reduxPersist:searchHistory']);
  });

  test('the next launch migrates the retained key and then cleans it', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv(legacyEntries());
    failReads(legacyStorage, 'reduxPersist:searchHistory');
    await boot({ fileStorage, legacyStorage });
    restoreReads(legacyStorage);

    const { store } = await boot({ fileStorage, legacyStorage });

    expect(store.getState().searchHistory.items).toEqual(['my saved query']);
    expect(store.getState().highlightTags.items).toEqual(['saved tag']);
    expect(legacyStorage.map.size).toBe(0);
    expect(pendingRecord(fileStorage)).toBeNull();

    // A third launch reads only the file store and keeps the restored data.
    const third = await boot({ fileStorage, legacyStorage });
    expect(third.store.getState().searchHistory.items).toEqual([
      'my saved query',
    ]);
    expect(third.store.getState().highlightTags.items).toEqual(['saved tag']);
  });

  test('a retry that fails again keeps the key for the launch after', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv(legacyEntries());
    failReads(legacyStorage, 'reduxPersist:searchHistory');
    await boot({ fileStorage, legacyStorage });

    failReads(legacyStorage, 'reduxPersist:searchHistory');
    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().searchHistory.items).toEqual([]);
    expect(legacyStorage.map.has('reduxPersist:searchHistory')).toBe(true);
    expect(pendingRecord(fileStorage)).toEqual(['reduxPersist:searchHistory']);

    restoreReads(legacyStorage);
    const third = await boot({ fileStorage, legacyStorage });
    expect(third.store.getState().searchHistory.items).toEqual([
      'my saved query',
    ]);
    expect(legacyStorage.map.size).toBe(0);
    expect(pendingRecord(fileStorage)).toBeNull();
  });

  test('when every key reads fine, all legacy keys are cleaned as before', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv(legacyEntries());

    const { store } = await boot({ fileStorage, legacyStorage });

    expect(store.getState().highlightTags.items).toEqual(['saved tag']);
    expect(store.getState().searchHistory.items).toEqual(['my saved query']);
    expect(legacyStorage.map.size).toBe(0);
    expect(fileStorage.map.has(LEGACY_PENDING_KEY)).toBe(false);
  });

  test('when every key read fails, nothing is deleted and the next launch migrates all', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv(legacyEntries());
    let failing = true;
    legacyStorage.getItem = jest.fn(async (key) => {
      if (failing && key.indexOf('reduxPersist:') === 0) {
        throw new Error('simulated read error');
      }
      return legacyStorage.map.has(key) ? legacyStorage.map.get(key) : null;
    });

    await boot({ fileStorage, legacyStorage });
    expect(legacyStorage.map.size).toBe(2);

    failing = false;
    const { store } = await boot({ fileStorage, legacyStorage });
    expect(store.getState().highlightTags.items).toEqual(['saved tag']);
    expect(store.getState().searchHistory.items).toEqual(['my saved query']);
    expect(legacyStorage.map.size).toBe(0);
    expect(pendingRecord(fileStorage)).toBeNull();
  });

  test('if the pending record cannot be written, no legacy key is deleted', async () => {
    const fileStorage = createInMemoryKv();
    const writeFile = fileStorage.setItem;
    // redux-persist-filesystem-storage resolves failed writes silently.
    fileStorage.setItem = jest.fn((key, val) =>
      key === LEGACY_PENDING_KEY ? Promise.resolve() : writeFile(key, val),
    );
    const legacyStorage = createInMemoryKv(legacyEntries());
    failReads(legacyStorage, 'reduxPersist:searchHistory');

    const { store } = await boot({ fileStorage, legacyStorage });

    expect(store.getState().highlightTags.items).toEqual(['saved tag']);
    expect(legacyStorage.map.size).toBe(2);
  });

  test('a failed muteUsers read keeps the legacy entities it needs and restores muted users next launch', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      ['reduxPersist:searchHistory', JSON.stringify({ items: ['q'] })],
      [
        'reduxPersist:entities',
        JSON.stringify({
          users: { 5: { id: 5, name: 'U5', profile_image_urls: {} } },
          illusts: {},
          novels: {},
        }),
      ],
      ['reduxPersist:muteUsers', JSON.stringify({ items: [5] })],
    ]);
    failReads(legacyStorage, 'reduxPersist:muteUsers');

    const first = await boot({ fileStorage, legacyStorage });
    expect(first.store.getState().muteUsers.items).toEqual([]);
    expect(legacyStorage.map.has('reduxPersist:muteUsers')).toBe(true);
    expect(legacyStorage.map.has('reduxPersist:entities')).toBe(true);
    expect(pendingRecord(fileStorage)).toEqual([
      'reduxPersist:entities',
      'reduxPersist:muteUsers',
    ]);

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().muteUsers.items).toEqual([
      { id: 5, name: 'U5', profile_image_urls: {} },
    ]);
    expect(second.store.getState().searchHistory.items).toEqual(['q']);
    expect(legacyStorage.map.size).toBe(0);
    expect(pendingRecord(fileStorage)).toBeNull();
  });

  test('a failed entities read holds back muteUsers and browsing history too, then restores them together', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      ['reduxPersist:searchHistory', JSON.stringify({ items: ['q'] })],
      [
        'reduxPersist:entities',
        JSON.stringify({
          users: { 5: { id: 5, name: 'U5', profile_image_urls: {} } },
          illusts: { 101: { id: 101, user: 5, title: 'I101' } },
          novels: {},
        }),
      ],
      ['reduxPersist:muteUsers', JSON.stringify({ items: [5] })],
      ['reduxPersist:browsingHistoryIllusts', JSON.stringify({ items: [101] })],
    ]);
    failReads(legacyStorage, 'reduxPersist:entities');

    const first = await boot({ fileStorage, legacyStorage });
    expect(first.store.getState().searchHistory.items).toEqual(['q']);
    expect(first.store.getState().muteUsers.items).toEqual([]);
    ['entities', 'muteUsers', 'browsingHistoryIllusts'].forEach((key) => {
      expect(legacyStorage.map.has(`reduxPersist:${key}`)).toBe(true);
    });
    expect(legacyStorage.map.has('reduxPersist:searchHistory')).toBe(false);

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().muteUsers.items).toEqual([
      { id: 5, name: 'U5', profile_image_urls: {} },
    ]);
    expect(second.store.getState().browsingHistoryIllusts.items).toEqual([101]);
    expect(second.store.getState().entities.illusts[101].title).toBe('I101');
    expect(legacyStorage.map.size).toBe(0);
    expect(pendingRecord(fileStorage)).toBeNull();
  });

  test('a failed v5 persist:root read keeps it and the next launch migrates it', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      [
        'persist:root',
        JSON.stringify({
          theme: JSON.stringify({ name: 'dark' }),
          searchHistory: JSON.stringify({ items: ['sakura'] }),
          _persist: JSON.stringify({ version: 1, rehydrated: true }),
        }),
      ],
    ]);
    failReads(legacyStorage, 'persist:root');

    const first = await boot({ fileStorage, legacyStorage });
    expect(first.store.getState().searchHistory.items).toEqual([]);
    expect(legacyStorage.map.has('persist:root')).toBe(true);
    expect(pendingRecord(fileStorage)).toEqual(['persist:root']);

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().theme).toEqual({ name: 'dark' });
    expect(second.store.getState().searchHistory.items).toEqual(['sakura']);
    expect(legacyStorage.map.size).toBe(0);
    expect(pendingRecord(fileStorage)).toBeNull();
  });

  test('a failed legacy key listing keeps every v4 key and the next launch migrates them', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv(legacyEntries());
    const listKeys = legacyStorage.getAllKeys;
    legacyStorage.getAllKeys = jest.fn(() =>
      Promise.reject(new Error('simulated listing error')),
    );

    await boot({ fileStorage, legacyStorage });
    expect(legacyStorage.map.size).toBe(2);
    expect(pendingRecord(fileStorage)).toEqual(['reduxPersist:']);

    legacyStorage.getAllKeys = listKeys;
    const { store } = await boot({ fileStorage, legacyStorage });
    expect(store.getState().highlightTags.items).toEqual(['saved tag']);
    expect(store.getState().searchHistory.items).toEqual(['my saved query']);
    expect(legacyStorage.map.size).toBe(0);
    expect(pendingRecord(fileStorage)).toBeNull();
  });

  test('PX2581-F1 (v4): retry merges recovered searchHistory without overwriting searches added after upgrade', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      ['reduxPersist:highlightTags', JSON.stringify({ items: ['saved tag'] })],
      [
        'reduxPersist:searchHistory',
        JSON.stringify({ items: ['old search', 'shared query'] }),
      ],
    ]);
    failReads(legacyStorage, 'reduxPersist:searchHistory');

    const first = await boot({ fileStorage, legacyStorage });
    first.persistor.persist();
    first.store.dispatch(addSearchHistory('shared query'));
    first.store.dispatch(addSearchHistory('new search'));
    await first.persistor.flush();
    first.persistor.pause();

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().searchHistory.items).toEqual([
      'new search',
      'shared query',
      'old search',
    ]);
    expect(second.store.getState().highlightTags.items).toEqual(['saved tag']);
    expect(legacyStorage.map.size).toBe(0);
    expect(pendingRecord(fileStorage)).toBeNull();
  });

  test('PX2581-F1 (v5): retry of failed persist:root preserves post-upgrade writes, entities, and user-changed settings', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      [
        'persist:root',
        JSON.stringify({
          theme: JSON.stringify({ name: 'dark' }),
          novelSettings: JSON.stringify({ fontSize: 18, lineHeight: 1.5 }),
          searchHistory: JSON.stringify({ items: ['old v5 search'] }),
          highlightTags: JSON.stringify({ items: ['old tag'] }),
          entities: JSON.stringify({
            users: {
              1: { id: 1, name: 'OldArtist', profile_image_urls: {} },
            },
            illusts: {
              101: { id: 101, user: 1, title: 'OldIllust' },
            },
            novels: {},
          }),
          browsingHistoryIllusts: JSON.stringify({ items: [101] }),
          auth: JSON.stringify({
            user: { id: 42, name: 'OldUser' },
            loaded: true,
          }),
          _persist: JSON.stringify({ version: 1, rehydrated: true }),
        }),
      ],
    ]);
    failReads(legacyStorage, 'persist:root');

    const first = await boot({ fileStorage, legacyStorage });
    first.persistor.persist();
    first.store.dispatch(addSearchHistory('new v5 search'));
    first.store.dispatch(
      setNovelSettings({ fontSize: 20, lineHeight: 1.2 }),
    );
    first.store.dispatch({
      type: 'TEST_ADD_ENTITIES',
      payload: {
        entities: {
          users: { 2: { id: 2, name: 'NewArtist', profile_image_urls: {} } },
          illusts: { 202: { id: 202, user: 2, title: 'NewIllust' } },
        },
      },
    });
    first.store.dispatch(addBrowsingHistoryIllusts(202));
    await first.persistor.flush();
    first.persistor.pause();

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });
    const state = second.store.getState();
    expect(state.searchHistory.items).toEqual([
      'new v5 search',
      'old v5 search',
    ]);
    expect(state.highlightTags.items).toEqual(['old tag']);
    expect(state.browsingHistoryIllusts.items).toEqual([202, 101]);
    expect(state.entities.illusts[101].title).toBe('OldIllust');
    expect(state.entities.illusts[202].title).toBe('NewIllust');
    expect(state.theme).toEqual({ name: 'dark' });
    expect(state.novelSettings.fontSize).toBe(20);
    expect(state.auth.user.id).toBe(42);
    // Rule 3: the user changed novelSettings after the upgrade, so the v5 value was never written;
    // persist:root stays for the next launch instead of being confirmed by the file contents.
    expect(legacyStorage.map.has('persist:root')).toBe(true);
    second.persistor.pause();

    // Next launch re-checks the kept root; the user's setting still wins and nothing is deleted.
    const third = await boot({ fileStorage, legacyStorage });
    expect(third.store.getState().novelSettings.fontSize).toBe(20);
    expect(third.store.getState().auth.user.id).toBe(42);
    expect(legacyStorage.map.has('persist:root')).toBe(true);
  });

  test('PX2581-F2: when pending record write fails silently, second launch does not delete unmigrated searchHistory', async () => {
    const fileStorage = createInMemoryKv();
    const writeFile = fileStorage.setItem;
    fileStorage.setItem = jest.fn((key, val) =>
      key === LEGACY_PENDING_KEY ? Promise.resolve() : writeFile(key, val),
    );
    const legacyStorage = createInMemoryKv(legacyEntries());
    failReads(legacyStorage, 'reduxPersist:searchHistory');

    const first = await boot({ fileStorage, legacyStorage });
    await first.persistor.flush();
    expect(legacyStorage.map.has('reduxPersist:searchHistory')).toBe(true);
    expect(legacyStorage.map.has('reduxPersist:highlightTags')).toBe(true);

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });
    const hasMigrated = second.store
      .getState()
      .searchHistory.items.includes('my saved query');
    const stillInLegacy = legacyStorage.map.has('reduxPersist:searchHistory');
    expect(hasMigrated || stillInLegacy).toBe(true);
    expect(second.store.getState().highlightTags.items).toEqual(['saved tag']);
  });

  test('PX2581-F2: when all migration metadata writes fail silently, second launch preserves all unconfirmed legacy keys', async () => {
    const fileStorage = createInMemoryKv();
    const writeFile = fileStorage.setItem;
    fileStorage.setItem = jest.fn((key, val) =>
      key === 'persist:root' ? writeFile(key, val) : Promise.resolve(),
    );
    const legacyStorage = createInMemoryKv(legacyEntries());
    failReads(legacyStorage, 'reduxPersist:searchHistory');

    const first = await boot({ fileStorage, legacyStorage });
    await first.persistor.flush();
    expect(legacyStorage.map.size).toBe(2);

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().highlightTags.items).toEqual(['saved tag']);
    expect(legacyStorage.map.has('reduxPersist:searchHistory')).toBe(true);
    expect(legacyStorage.map.has('reduxPersist:highlightTags')).toBe(true);
  });

  test('PX2581-F1 (v5): retry does not overwrite an account logged in after upgrade', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      [
        'persist:root',
        JSON.stringify({
          auth: JSON.stringify({
            user: { id: 42, name: 'OldUser' },
            loaded: true,
          }),
          searchHistory: JSON.stringify({ items: ['old'] }),
          _persist: JSON.stringify({ version: 1, rehydrated: true }),
        }),
      ],
    ]);
    failReads(legacyStorage, 'persist:root');

    const first = await boot({ fileStorage, legacyStorage });
    first.persistor.persist();
    first.store.dispatch({
      type: AUTH_LOGIN.SUCCESS,
      payload: {
        user: { id: 99, name: 'NewUser' },
        timestamp: 123456,
      },
    });
    await first.persistor.flush();
    first.persistor.pause();

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().auth.user.id).toBe(99);
    expect(second.store.getState().searchHistory.items).toEqual(['old']);
  });

  test('PX2581-F2: once metadata writes recover after a failed first launch, next launch retries and migrates unconfirmed keys', async () => {
    const fileStorage = createInMemoryKv();
    const writeFile = fileStorage.setItem;
    fileStorage.setItem = jest.fn((key, val) =>
      key === 'persist:root' ? writeFile(key, val) : Promise.resolve(),
    );
    const legacyStorage = createInMemoryKv(legacyEntries());
    failReads(legacyStorage, 'reduxPersist:searchHistory');

    const first = await boot({ fileStorage, legacyStorage });
    await first.persistor.flush();
    expect(legacyStorage.map.has('reduxPersist:searchHistory')).toBe(true);
    expect(legacyStorage.map.has('reduxPersist:highlightTags')).toBe(true);

    // Metadata writes recover and legacy reads succeed on subsequent launches.
    fileStorage.setItem = writeFile;
    restoreReads(legacyStorage);

    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().searchHistory.items).toEqual([
      'my saved query',
    ]);
    expect(second.store.getState().highlightTags.items).toEqual(['saved tag']);
    expect(legacyStorage.map.size).toBe(0);
    expect(pendingRecord(fileStorage)).toBeNull();

    const third = await boot({ fileStorage, legacyStorage });
    expect(third.store.getState().searchHistory.items).toEqual([
      'my saved query',
    ]);
  });

  test('PX2581-F3: v5 root migration does not confirm or delete unread v4 keys whose slice was absent from v5', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      [
        'persist:root',
        JSON.stringify({
          highlightTags: JSON.stringify({ items: ['v5 tag'] }),
          _persist: JSON.stringify({ version: 1, rehydrated: true }),
        }),
      ],
      [
        'reduxPersist:searchHistory',
        JSON.stringify({ items: ['v4-only search'] }),
      ],
    ]);

    const first = await boot({ fileStorage, legacyStorage });
    const searchReadCalls = legacyStorage.getItem.mock.calls.filter(
      ([key]) => key === 'reduxPersist:searchHistory',
    ).length;
    expect(searchReadCalls).toBe(0);
    expect(first.store.getState().highlightTags.items).toEqual(['v5 tag']);
    expect(legacyStorage.map.has('persist:root')).toBe(false);
    expect(legacyStorage.map.has('reduxPersist:searchHistory')).toBe(true);

    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().searchHistory.items).toEqual([
      'v4-only search',
    ]);
    expect(second.store.getState().highlightTags.items).toEqual(['v5 tag']);
    expect(legacyStorage.map.size).toBe(0);
  });

  test('PX2581-F4: retry of failed v5 persist:root does not undo an explicit AUTH_LOGOUT.SUCCESS persisted to file', async () => {
    const fileStorage = createInMemoryKv();
    const legacyUser = { id: 41, name: 'OldUser' };
    const legacyStorage = createInMemoryKv([
      [
        'persist:root',
        JSON.stringify({
          auth: JSON.stringify({ user: legacyUser, loaded: true }),
          searchHistory: JSON.stringify({ items: ['old v5 search'] }),
          _persist: JSON.stringify({ version: 1, rehydrated: true }),
        }),
      ],
      [
        'reduxPersist:auth',
        JSON.stringify({ user: legacyUser, loaded: true }),
      ],
    ]);
    failReads(legacyStorage, 'persist:root');

    const first = await boot({ fileStorage, legacyStorage });
    expect(first.store.getState().auth.user.id).toBe(41);

    first.persistor.persist();
    first.store.dispatch({ type: AUTH_LOGOUT.SUCCESS });
    await first.persistor.flush();
    first.persistor.pause();
    expect(first.store.getState().auth.user).toBeNull();

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().auth.user).toBeNull();
    expect(second.store.getState().searchHistory.items).toEqual([
      'old v5 search',
    ]);
    // PX2581-F11 rule 3: the v5 auth was not written (user logged out after
    // the upgrade), so persist:root is kept; the v4 key was already migrated.
    expect(legacyStorage.map.has('persist:root')).toBe(true);
    expect(legacyStorage.map.has('reduxPersist:auth')).toBe(false);
  });

  test('PX2581-F5: v5 root with empty searchHistory does not delete unread v4 searchHistory and second launch migrates it', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      [
        'persist:root',
        JSON.stringify({
          searchHistory: JSON.stringify({ items: [] }),
          _persist: JSON.stringify({ version: 1, rehydrated: true }),
        }),
      ],
      [
        'reduxPersist:searchHistory',
        JSON.stringify({ items: ['v4-only search'] }),
      ],
    ]);

    const first = await boot({ fileStorage, legacyStorage });
    const firstReadCalls = legacyStorage.getItem.mock.calls.filter(
      ([key]) => key === 'reduxPersist:searchHistory',
    ).length;
    expect(firstReadCalls).toBe(0);
    expect(first.store.getState().searchHistory.items).toEqual([]);
    expect(legacyStorage.map.has('persist:root')).toBe(false);
    expect(legacyStorage.map.has('reduxPersist:searchHistory')).toBe(true);

    const second = await boot({ fileStorage, legacyStorage });
    const secondReadCalls = legacyStorage.getItem.mock.calls.filter(
      ([key]) => key === 'reduxPersist:searchHistory',
    ).length;
    expect(secondReadCalls).toBe(1);
    expect(second.store.getState().searchHistory.items).toEqual([
      'v4-only search',
    ]);
    expect(legacyStorage.map.size).toBe(0);
  });

  test('PX2581-F5: retry merges recovered v4 and v5 values for the same slice without dropping v4 items', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      [
        'persist:root',
        JSON.stringify({
          searchHistory: JSON.stringify({ items: ['v5 search'] }),
          _persist: JSON.stringify({ version: 1, rehydrated: true }),
        }),
      ],
      ['reduxPersist:searchHistory', JSON.stringify({ items: ['v4 search'] })],
    ]);
    const realGetItem = legacyStorage.getItem;
    let failFirstReads = true;
    legacyStorage.getItem = jest.fn((key) => {
      if (
        failFirstReads &&
        (key === 'persist:root' || key === 'reduxPersist:searchHistory')
      ) {
        return Promise.reject(new Error('simulated first read failure'));
      }
      return realGetItem(key);
    });

    const first = await boot({ fileStorage, legacyStorage });
    expect(first.store.getState().searchHistory.items).toEqual([]);
    expect(legacyStorage.map.has('persist:root')).toBe(true);
    expect(legacyStorage.map.has('reduxPersist:searchHistory')).toBe(true);

    failFirstReads = false;
    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().searchHistory.items).toEqual([
      'v5 search',
      'v4 search',
    ]);
    expect(legacyStorage.map.size).toBe(0);
  });

  test('PX2581-F6: repeated retry preserves the original baseline and keeps post-upgrade scalar edits', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      ['reduxPersist:highlightTags', JSON.stringify({ items: ['saved tag'] })],
      [
        'reduxPersist:novelSettings',
        JSON.stringify({ fontSize: 18, lineHeight: 1.5 }),
      ],
    ]);
    failReads(legacyStorage, 'reduxPersist:novelSettings', 2);

    const first = await boot({ fileStorage, legacyStorage });
    expect(first.store.getState().novelSettings.fontSize).toBe(14);
    first.persistor.persist();
    first.store.dispatch(setNovelSettings({ fontSize: 20, lineHeight: 1.2 }));
    await first.persistor.flush();
    first.persistor.pause();

    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().novelSettings.fontSize).toBe(20);
    expect(legacyStorage.map.has('reduxPersist:novelSettings')).toBe(true);

    const third = await boot({ fileStorage, legacyStorage });
    expect(third.store.getState().novelSettings).toEqual({
      fontSize: 20,
      lineHeight: 1.2,
    });
    // PX2581-F11 rule 3: the legacy value was not written, so its key stays.
    expect(legacyStorage.map.has('reduxPersist:novelSettings')).toBe(true);
    expect(legacyStorage.map.has('reduxPersist:highlightTags')).toBe(false);
  });

  test('PX2581-F6: silent baseline write failure restores untouched default scalar or preserves modified local value without deleting legacy key', async () => {
    // Untouched default scalar still recovers legacy value.
    const untouchedFile = createInMemoryKv();
    const realSetUntouched = untouchedFile.setItem;
    untouchedFile.setItem = jest.fn((key, val) =>
      key === LEGACY_BASELINE_KEY
        ? Promise.resolve()
        : realSetUntouched(key, val),
    );
    const untouchedLegacy = createInMemoryKv([
      ['reduxPersist:highlightTags', JSON.stringify({ items: ['saved tag'] })],
      [
        'reduxPersist:novelSettings',
        JSON.stringify({ fontSize: 18, lineHeight: 1.5 }),
      ],
    ]);
    failReads(untouchedLegacy, 'reduxPersist:novelSettings');

    const firstUntouched = await boot({
      fileStorage: untouchedFile,
      legacyStorage: untouchedLegacy,
    });
    expect(firstUntouched.store.getState().novelSettings.fontSize).toBe(14);
    expect(untouchedFile.map.has(LEGACY_BASELINE_KEY)).toBe(false);

    restoreReads(untouchedLegacy);
    const secondUntouched = await boot({
      fileStorage: untouchedFile,
      legacyStorage: untouchedLegacy,
    });
    expect(secondUntouched.store.getState().novelSettings).toEqual({
      fontSize: 18,
      lineHeight: 1.5,
    });
    expect(untouchedLegacy.map.has('reduxPersist:novelSettings')).toBe(false);

    // Modified local scalar without a persisted baseline must not be overwritten or lose legacy key.
    const modifiedFile = createInMemoryKv();
    const realSetModified = modifiedFile.setItem;
    modifiedFile.setItem = jest.fn((key, val) =>
      key === LEGACY_BASELINE_KEY
        ? Promise.resolve()
        : realSetModified(key, val),
    );
    const modifiedLegacy = createInMemoryKv([
      ['reduxPersist:highlightTags', JSON.stringify({ items: ['saved tag'] })],
      [
        'reduxPersist:novelSettings',
        JSON.stringify({ fontSize: 18, lineHeight: 1.5 }),
      ],
    ]);
    failReads(modifiedLegacy, 'reduxPersist:novelSettings');

    const firstModified = await boot({
      fileStorage: modifiedFile,
      legacyStorage: modifiedLegacy,
    });
    firstModified.persistor.persist();
    firstModified.store.dispatch(
      setNovelSettings({ fontSize: 20, lineHeight: 1.2 }),
    );
    await firstModified.persistor.flush();
    firstModified.persistor.pause();

    restoreReads(modifiedLegacy);
    const secondModified = await boot({
      fileStorage: modifiedFile,
      legacyStorage: modifiedLegacy,
    });
    expect(secondModified.store.getState().novelSettings).toEqual({
      fontSize: 20,
      lineHeight: 1.2,
    });
    expect(modifiedLegacy.map.has('reduxPersist:novelSettings')).toBe(true);
  });

  test('PX2581-F6: v4-only scalar beside a partial v5 root is retained on first launch and restored on second launch', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      [
        'persist:root',
        JSON.stringify({
          highlightTags: JSON.stringify({ items: ['v5 tag'] }),
          _persist: JSON.stringify({ version: 1, rehydrated: true }),
        }),
      ],
      [
        'reduxPersist:novelSettings',
        JSON.stringify({ fontSize: 18, lineHeight: 1.5 }),
      ],
    ]);

    const first = await boot({ fileStorage, legacyStorage });
    expect(first.store.getState().highlightTags.items).toEqual(['v5 tag']);
    expect(legacyStorage.map.has('persist:root')).toBe(false);
    expect(legacyStorage.map.has('reduxPersist:novelSettings')).toBe(true);

    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().novelSettings).toEqual({
      fontSize: 18,
      lineHeight: 1.5,
    });
    expect(legacyStorage.map.size).toBe(0);
  });

  test('PX2581-F7: preserves post-upgrade scalar edits dispatched concurrently during first-launch cleanup', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      ['reduxPersist:highlightTags', JSON.stringify({ items: ['saved tag'] })],
      [
        'reduxPersist:novelSettings',
        JSON.stringify({ fontSize: 18, lineHeight: 1.5 }),
      ],
    ]);
    failReads(legacyStorage, 'reduxPersist:novelSettings');

    let app;
    let dispatchedDuringCleanup = false;
    const realRemoveMany = legacyStorage.removeMany;
    legacyStorage.removeMany = jest.fn(async (keys) => {
      if (!dispatchedDuringCleanup && app) {
        dispatchedDuringCleanup = true;
        app.store.dispatch(setNovelSettings({ fontSize: 20, lineHeight: 1.2 }));
      }
      return realRemoveMany(keys);
    });

    app = configureStore({
      fileStorage,
      legacyStorage,
      fileSystem: createFakeFs(fileStorage.map),
      runSagas: false,
    });
    await app.persistor.legacyCleanupPromise;
    expect(dispatchedDuringCleanup).toBe(true);
    app.persistor.persist();
    await app.persistor.flush();
    app.persistor.pause();

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().novelSettings).toEqual({
      fontSize: 20,
      lineHeight: 1.2,
    });
    // PX2581-F11 rule 3: the legacy value was not written, so its key stays.
    expect(legacyStorage.map.has('reduxPersist:novelSettings')).toBe(true);
  });

  test('PX2581-F7: transient baseline write failure does not backfill from launch 2 state or clobber user edit', async () => {
    const fileStorage = createInMemoryKv();
    let failBaselineOnce = true;
    const realSetItem = fileStorage.setItem;
    fileStorage.setItem = jest.fn((key, val) => {
      if (key === LEGACY_BASELINE_KEY && failBaselineOnce) {
        failBaselineOnce = false;
        return Promise.resolve();
      }
      return realSetItem(key, val);
    });
    const legacyStorage = createInMemoryKv([
      ['reduxPersist:highlightTags', JSON.stringify({ items: ['saved tag'] })],
      [
        'reduxPersist:novelSettings',
        JSON.stringify({ fontSize: 18, lineHeight: 1.5 }),
      ],
    ]);
    failReads(legacyStorage, 'reduxPersist:novelSettings');

    const first = await boot({ fileStorage, legacyStorage });
    expect(fileStorage.map.has(LEGACY_BASELINE_KEY)).toBe(false);
    first.persistor.persist();
    first.store.dispatch(setNovelSettings({ fontSize: 20, lineHeight: 1.2 }));
    await first.persistor.flush();
    first.persistor.pause();

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().novelSettings).toEqual({
      fontSize: 20,
      lineHeight: 1.2,
    });
    expect(fileStorage.map.has(LEGACY_BASELINE_KEY)).toBe(false);
    expect(legacyStorage.map.has('reduxPersist:novelSettings')).toBe(true);

    const third = await boot({ fileStorage, legacyStorage });
    expect(third.store.getState().novelSettings).toEqual({
      fontSize: 20,
      lineHeight: 1.2,
    });
    expect(legacyStorage.map.has('reduxPersist:novelSettings')).toBe(true);
  });

  test('PX2581-F8: retains malformed v4 JSON key without deleting it while migrating readable siblings', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      ['reduxPersist:highlightTags', JSON.stringify({ items: ['saved tag'] })],
      ['reduxPersist:novelSettings', '{not valid json'],
    ]);

    const first = await boot({ fileStorage, legacyStorage });
    expect(first.store.getState().highlightTags.items).toEqual(['saved tag']);
    expect(legacyStorage.map.has('reduxPersist:highlightTags')).toBe(false);
    expect(legacyStorage.map.get('reduxPersist:novelSettings')).toBe(
      '{not valid json',
    );
    expect(pendingRecord(fileStorage)).toEqual(['reduxPersist:novelSettings']);

    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().highlightTags.items).toEqual(['saved tag']);
    expect(legacyStorage.map.get('reduxPersist:novelSettings')).toBe(
      '{not valid json',
    );
    expect(pendingRecord(fileStorage)).toEqual(['reduxPersist:novelSettings']);
  });

  test('PX2581-F9: v5 explicit logged-out user: null blocks stale v4 auth while missing v5 auth still restores v4 auth', async () => {
    const loggedOutFile = createInMemoryKv();
    const loggedOutLegacy = createInMemoryKv([
      [
        'persist:root',
        JSON.stringify({
          auth: JSON.stringify({ user: null, loaded: true }),
          _persist: JSON.stringify({ version: 3, rehydrated: true }),
        }),
      ],
      [
        'reduxPersist:auth',
        JSON.stringify({ user: { id: 41, name: 'v4-user' } }),
      ],
    ]);

    const loggedOutFirst = await boot({
      fileStorage: loggedOutFile,
      legacyStorage: loggedOutLegacy,
    });
    expect(loggedOutFirst.store.getState().auth.user).toBeNull();

    const loggedOutSecond = await boot({
      fileStorage: loggedOutFile,
      legacyStorage: loggedOutLegacy,
    });
    expect(loggedOutSecond.store.getState().auth.user).toBeNull();
    expect(loggedOutLegacy.map.size).toBe(0);

    const partialFile = createInMemoryKv();
    const partialLegacy = createInMemoryKv([
      [
        'persist:root',
        JSON.stringify({
          highlightTags: JSON.stringify({ items: ['v5 tag'] }),
          _persist: JSON.stringify({ version: 3, rehydrated: true }),
        }),
      ],
      [
        'reduxPersist:auth',
        JSON.stringify({ user: { id: 41, name: 'v4-user' } }),
      ],
    ]);

    await boot({ fileStorage: partialFile, legacyStorage: partialLegacy });
    const partialSecond = await boot({
      fileStorage: partialFile,
      legacyStorage: partialLegacy,
    });
    expect(partialSecond.store.getState().auth.user).toEqual({
      id: 41,
      name: 'v4-user',
    });
    expect(partialLegacy.map.size).toBe(0);
  });

  test('PX2581-F10: post-migrate initialScreenSettings baseline restores v5 choice when user did not edit', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      [
        'reduxPersist:initialScreenSettings',
        JSON.stringify({ routeName: SCREENS.Ranking }),
      ],
      [
        'persist:root',
        JSON.stringify({
          initialScreenSettings: JSON.stringify({
            routeName: SCREENS.Recommended,
          }),
          _persist: JSON.stringify({ version: 0, rehydrated: true }),
        }),
      ],
    ]);
    const failed = failReads(legacyStorage, 'persist:root');

    const first = await boot({ fileStorage, legacyStorage });
    expect(failed()).toBe(1);
    expect(first.store.getState().initialScreenSettings.routeName).toBe(
      SCREENS.RankingPreview,
    );
    expect(legacyStorage.map.has('persist:root')).toBe(true);

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().initialScreenSettings.routeName).toBe(
      SCREENS.Recommended,
    );
    expect(legacyStorage.map.has('persist:root')).toBe(false);
  });

  test('PX2581-F10: preserves user edit to initialScreenSettings over v5 and keeps persist:root when baseline fails', async () => {
    const editedFile = createInMemoryKv();
    const editedLegacy = createInMemoryKv([
      [
        'reduxPersist:initialScreenSettings',
        JSON.stringify({ routeName: SCREENS.Ranking }),
      ],
      [
        'persist:root',
        JSON.stringify({
          initialScreenSettings: JSON.stringify({
            routeName: SCREENS.Recommended,
          }),
          _persist: JSON.stringify({ version: 0, rehydrated: true }),
        }),
      ],
    ]);
    failReads(editedLegacy, 'persist:root');

    const firstEdited = await boot({
      fileStorage: editedFile,
      legacyStorage: editedLegacy,
    });
    expect(firstEdited.store.getState().initialScreenSettings.routeName).toBe(
      SCREENS.RankingPreview,
    );
    firstEdited.persistor.persist();
    firstEdited.store.dispatch(setInitialRoute(SCREENS.Trending));
    await firstEdited.persistor.flush();
    firstEdited.persistor.pause();

    restoreReads(editedLegacy);
    const secondEdited = await boot({
      fileStorage: editedFile,
      legacyStorage: editedLegacy,
    });
    expect(secondEdited.store.getState().initialScreenSettings.routeName).toBe(
      SCREENS.Trending,
    );
    // Rule 3: the edited route was kept, so the unwritten v5 value keeps persist:root.
    expect(editedLegacy.map.has('persist:root')).toBe(true);

    // Without a persisted baseline, RankingPreview != default Recommended cannot be proven untouched,
    // so persist:root must be retained instead of deleting unconfirmed v5 Recommended.
    const unconfirmedFile = createInMemoryKv();
    const realSetItem = unconfirmedFile.setItem;
    unconfirmedFile.setItem = jest.fn((key, val) =>
      key === LEGACY_BASELINE_KEY
        ? Promise.resolve()
        : realSetItem(key, val),
    );
    const unconfirmedLegacy = createInMemoryKv([
      [
        'reduxPersist:initialScreenSettings',
        JSON.stringify({ routeName: SCREENS.Ranking }),
      ],
      [
        'persist:root',
        JSON.stringify({
          initialScreenSettings: JSON.stringify({
            routeName: SCREENS.Recommended,
          }),
          _persist: JSON.stringify({ version: 0, rehydrated: true }),
        }),
      ],
    ]);
    failReads(unconfirmedLegacy, 'persist:root');

    const firstUnconfirmed = await boot({
      fileStorage: unconfirmedFile,
      legacyStorage: unconfirmedLegacy,
    });
    expect(firstUnconfirmed.store.getState().initialScreenSettings.routeName).toBe(
      SCREENS.RankingPreview,
    );

    restoreReads(unconfirmedLegacy);
    const secondUnconfirmed = await boot({
      fileStorage: unconfirmedFile,
      legacyStorage: unconfirmedLegacy,
    });
    expect(
      secondUnconfirmed.store.getState().initialScreenSettings.routeName,
    ).toBe(SCREENS.RankingPreview);
    expect(unconfirmedLegacy.map.has('persist:root')).toBe(true);
  });

  test('PX2581-F10: merges autoMergeLevel2 defaults in baseline and preserves v4-only migration behavior', async () => {
    const partialScalarFile = createInMemoryKv();
    const partialScalarLegacy = createInMemoryKv([
      ['reduxPersist:novelSettings', JSON.stringify({ fontSize: 16 })],
      [
        'persist:root',
        JSON.stringify({
          novelSettings: JSON.stringify({ fontSize: 22, lineHeight: 1.8 }),
          _persist: JSON.stringify({ version: 1, rehydrated: true }),
        }),
      ],
    ]);
    failReads(partialScalarLegacy, 'persist:root');

    const firstPartial = await boot({
      fileStorage: partialScalarFile,
      legacyStorage: partialScalarLegacy,
    });
    expect(firstPartial.store.getState().novelSettings.fontSize).toBe(16);

    restoreReads(partialScalarLegacy);
    const secondPartial = await boot({
      fileStorage: partialScalarFile,
      legacyStorage: partialScalarLegacy,
    });
    expect(secondPartial.store.getState().novelSettings).toEqual({
      fontSize: 22,
      lineHeight: 1.8,
    });
    expect(partialScalarLegacy.map.has('persist:root')).toBe(false);

    const v4OnlyFile = createInMemoryKv();
    const v4OnlyLegacy = createInMemoryKv([
      [
        'reduxPersist:initialScreenSettings',
        JSON.stringify({ routeName: SCREENS.Ranking }),
      ],
      ['reduxPersist:novelSettings', JSON.stringify({ fontSize: 18, lineHeight: 1.5 })],
      [
        'reduxPersist:entities',
        JSON.stringify({
          illusts: {},
          novels: {},
          users: {
            '123': {
              id: 123,
              name: 'muted-user',
              profile_image_urls: { medium: 'https://example.com/u.jpg' },
            },
          },
        }),
      ],
      ['reduxPersist:muteUsers', JSON.stringify({ items: [123] })],
    ]);
    failReads(v4OnlyLegacy, 'reduxPersist:novelSettings');

    const firstV4Only = await boot({
      fileStorage: v4OnlyFile,
      legacyStorage: v4OnlyLegacy,
    });
    expect(firstV4Only.store.getState().initialScreenSettings.routeName).toBe(
      SCREENS.RankingPreview,
    );
    expect(firstV4Only.store.getState().muteUsers.items).toEqual([
      {
        id: 123,
        name: 'muted-user',
        profile_image_urls: { medium: 'https://example.com/u.jpg' },
      },
    ]);

    restoreReads(v4OnlyLegacy);
    const secondV4Only = await boot({
      fileStorage: v4OnlyFile,
      legacyStorage: v4OnlyLegacy,
    });
    expect(secondV4Only.store.getState().initialScreenSettings.routeName).toBe(
      SCREENS.RankingPreview,
    );
    expect(secondV4Only.store.getState().novelSettings).toEqual({
      fontSize: 18,
      lineHeight: 1.5,
    });
    expect(v4OnlyLegacy.map.size).toBe(0);
  });
});

// PX2581-F11: a v5 persist:root that fails its first read is retried with the
// same rule as every other slice (mergeRetriedSlice): an untouched slice takes
// the later legacy value, a user-changed slice is kept, and persist:root is
// deleted only once its values are actually in the new store.
describe('PX2581-F11: delayed v5 auth on retry', () => {
  const v4User = { id: 'v4-user', account: 'old' };
  const v5User = { id: 'v5-user', account: 'new' };
  const legacyWithV5Auth = (v5Auth) =>
    createInMemoryKv([
      ['reduxPersist:auth', JSON.stringify({ user: v4User, loaded: true })],
      [
        'persist:root',
        JSON.stringify({
          ...(v5Auth !== undefined ? { auth: JSON.stringify(v5Auth) } : {}),
          searchHistory: JSON.stringify({ items: ['v5 search'] }),
          _persist: JSON.stringify({ version: 1, rehydrated: true }),
        }),
      ],
    ]);

  const rewriteAuthGeneration = (
    fileStorage,
    { fileGeneration, baselineGeneration },
  ) => {
    const root = JSON.parse(fileStorage.map.get('persist:root'));
    const fileAuth = JSON.parse(root.auth);
    if (fileGeneration === undefined) {
      delete fileAuth.sessionGeneration;
    } else {
      fileAuth.sessionGeneration = fileGeneration;
    }
    root.auth = JSON.stringify(fileAuth);
    fileStorage.map.set('persist:root', JSON.stringify(root));

    const baseline = JSON.parse(fileStorage.map.get(LEGACY_BASELINE_KEY));
    if (baselineGeneration === undefined) {
      delete baseline.auth.sessionGeneration;
    } else {
      baseline.auth.sessionGeneration = baselineGeneration;
    }
    fileStorage.map.set(LEGACY_BASELINE_KEY, JSON.stringify(baseline));
  };

  const prepareExplicitRelogin = async (v5Auth) => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = legacyWithV5Auth(v5Auth);
    failReads(legacyStorage, 'persist:root');

    const first = await boot({ fileStorage, legacyStorage });
    first.persistor.persist();
    first.store.dispatch({ type: AUTH_LOGOUT.SUCCESS });
    first.store.dispatch({
      type: AUTH_LOGIN.SUCCESS,
      payload: { user: v4User, timestamp: 1 },
    });
    await first.persistor.flush();
    first.persistor.pause();
    restoreReads(legacyStorage);
    return { fileStorage, legacyStorage };
  };

  test('PX-3396: old auth without generation keeps an explicit relogin over delayed v5 logout', async () => {
    const { fileStorage, legacyStorage } = await prepareExplicitRelogin({
      user: null,
      loaded: true,
    });
    rewriteAuthGeneration(fileStorage, {
      fileGeneration: undefined,
      baselineGeneration: undefined,
    });

    const second = await boot({ fileStorage, legacyStorage });

    expect(second.store.getState().auth.user).toEqual(v4User);
    expect(second.store.getState().auth.loggedOut).toBe(false);
    expect(legacyStorage.map.has('persist:root')).toBe(true);
  });

  test('PX-3396: old auth without generation keeps an explicit relogin over delayed v5 account B', async () => {
    const { fileStorage, legacyStorage } = await prepareExplicitRelogin({
      user: { id: 'legacy-b', account: 'new', accessToken: 'b-token' },
      loaded: true,
    });
    rewriteAuthGeneration(fileStorage, {
      fileGeneration: undefined,
      baselineGeneration: undefined,
    });

    const second = await boot({ fileStorage, legacyStorage });

    expect(second.store.getState().auth.user).toEqual(v4User);
    expect(second.store.getState().auth.loggedOut).toBe(false);
    expect(legacyStorage.map.has('persist:root')).toBe(true);
  });

  test.each([null, -1, ''])(
    'PX-3396: invalid file session generation %p keeps the current relogin',
    async (fileGeneration) => {
      const { fileStorage, legacyStorage } = await prepareExplicitRelogin({
        user: null,
        loaded: true,
      });
      rewriteAuthGeneration(fileStorage, {
        fileGeneration,
        baselineGeneration: 0,
      });

      const second = await boot({ fileStorage, legacyStorage });

      expect(second.store.getState().auth.user).toEqual(v4User);
      expect(second.store.getState().auth.loggedOut).toBe(false);
      expect(legacyStorage.map.has('persist:root')).toBe(true);
    },
  );

  test('PX-3396: one-sided missing generation keeps the current relogin', async () => {
    const { fileStorage, legacyStorage } = await prepareExplicitRelogin({
      user: null,
      loaded: true,
    });
    rewriteAuthGeneration(fileStorage, {
      fileGeneration: undefined,
      baselineGeneration: 0,
    });

    const second = await boot({ fileStorage, legacyStorage });

    expect(second.store.getState().auth.user).toEqual(v4User);
    expect(second.store.getState().auth.loggedOut).toBe(false);
    expect(legacyStorage.map.has('persist:root')).toBe(true);
  });

  test('a delayed v5 logout replaces the untouched v4 login', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = legacyWithV5Auth({ user: null, loaded: true });
    failReads(legacyStorage, 'persist:root');

    const first = await boot({ fileStorage, legacyStorage });
    expect(first.store.getState().auth.user).toEqual(v4User);
    expect(legacyStorage.map.has('persist:root')).toBe(true);

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().auth.user).toBeNull();
    expect(second.store.getState().auth.loggedOut).toBe(true);
    expect(legacyStorage.map.has('persist:root')).toBe(false);

    const third = await boot({ fileStorage, legacyStorage });
    expect(third.store.getState().auth.user).toBeNull();
  });

  test('a delayed newer v5 login replaces the untouched v4 login', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = legacyWithV5Auth({ user: v5User, loaded: true });
    failReads(legacyStorage, 'persist:root');

    await boot({ fileStorage, legacyStorage });
    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });

    expect(second.store.getState().auth.user).toEqual(v5User);
    expect(second.store.getState().searchHistory.items).toEqual(['v5 search']);
    expect(legacyStorage.map.has('persist:root')).toBe(false);
  });

  test('PX-2650: delayed v5 logout wins after an automatic token refresh', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      [
        'reduxPersist:auth',
        JSON.stringify({
          user: { id: 42, account: 'old', refreshToken: 'old-refresh' },
          loaded: true,
        }),
      ],
      [
        'persist:root',
        JSON.stringify({
          auth: JSON.stringify({ user: null, loaded: true }),
          _persist: JSON.stringify({ version: 1, rehydrated: true }),
        }),
      ],
    ]);
    failReads(legacyStorage, 'persist:root');

    const first = await boot({ fileStorage, legacyStorage });
    first.persistor.persist();
    first.store.dispatch(
      refreshAccessTokenSuccess({
        user: { id: 42, account: 'old' },
        access_token: 'new-access',
        refresh_token: 'new-refresh',
        expires_in: 3600,
      }),
    );
    expect(first.store.getState().auth.sessionGeneration).toBe(0);
    await first.persistor.flush();
    first.persistor.pause();

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });

    expect(second.store.getState().auth.user).toBeNull();
    expect(second.store.getState().auth.loggedOut).toBe(true);
    expect(legacyStorage.map.has('persist:root')).toBe(false);
  });

  test('PX-2650: same-account refresh keeps the newest token and confirms legacy auth', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      [
        'reduxPersist:auth',
        JSON.stringify({
          user: { id: 42, account: 'old', refreshToken: 'old-refresh' },
          loaded: true,
        }),
      ],
      [
        'persist:root',
        JSON.stringify({
          auth: JSON.stringify({
            user: {
              id: 42,
              account: 'old',
              accessToken: 'legacy-access',
              refreshToken: 'legacy-refresh',
            },
            loaded: true,
          }),
          _persist: JSON.stringify({ version: 1, rehydrated: true }),
        }),
      ],
    ]);
    failReads(legacyStorage, 'persist:root');

    const first = await boot({ fileStorage, legacyStorage });
    first.persistor.persist();
    first.store.dispatch(
      refreshAccessTokenSuccess({
        user: { id: 42, account: 'old' },
        access_token: 'new-access',
        refresh_token: 'new-refresh',
        expires_in: 3600,
      }),
    );
    expect(first.store.getState().auth.sessionGeneration).toBe(0);
    await first.persistor.flush();
    first.persistor.pause();

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });
    const user = second.store.getState().auth.user;

    expect(user.id).toBe(42);
    expect(user.accessToken).toBe('new-access');
    expect(user.refreshToken).toBe('new-refresh');
    expect(legacyStorage.map.has('persist:root')).toBe(false);
  });

  test('PX-3396: same-account relogin wins over a delayed v5 logout', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = legacyWithV5Auth({ user: null, loaded: true });
    failReads(legacyStorage, 'persist:root');

    const first = await boot({ fileStorage, legacyStorage });
    first.persistor.persist();
    first.store.dispatch({ type: AUTH_LOGOUT.SUCCESS });
    first.store.dispatch({
      type: AUTH_LOGIN.SUCCESS,
      payload: { user: v4User, timestamp: 1 },
    });
    expect(first.store.getState().auth.sessionGeneration).toBe(2);
    await first.persistor.flush();
    first.persistor.pause();

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });

    expect(second.store.getState().auth.user).toEqual(v4User);
    expect(second.store.getState().auth.loggedOut).toBe(false);
    expect(legacyStorage.map.has('persist:root')).toBe(true);
  });

  test('PX-3396: switching to B and back to A keeps the final explicit login', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = legacyWithV5Auth({ user: null, loaded: true });
    failReads(legacyStorage, 'persist:root');

    const first = await boot({ fileStorage, legacyStorage });
    first.persistor.persist();
    first.store.dispatch({ type: AUTH_LOGOUT.SUCCESS });
    first.store.dispatch({
      type: AUTH_LOGIN.SUCCESS,
      payload: { user: v5User, timestamp: 1 },
    });
    first.store.dispatch({ type: AUTH_LOGOUT.SUCCESS });
    first.store.dispatch({
      type: AUTH_LOGIN.SUCCESS,
      payload: { user: v4User, timestamp: 2 },
    });
    expect(first.store.getState().auth.sessionGeneration).toBe(4);
    await first.persistor.flush();
    first.persistor.pause();

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });

    expect(second.store.getState().auth.user).toEqual(v4User);
    expect(second.store.getState().auth.loggedOut).toBe(false);
    expect(legacyStorage.map.has('persist:root')).toBe(true);
  });

  test('a login made after the upgrade is kept and persist:root is not deleted', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = legacyWithV5Auth({ user: v5User, loaded: true });
    failReads(legacyStorage, 'persist:root');

    const first = await boot({ fileStorage, legacyStorage });
    first.persistor.persist();
    first.store.dispatch({
      type: AUTH_LOGIN.SUCCESS,
      payload: { user: { id: 'relogin-user' }, timestamp: 1 },
    });
    await first.persistor.flush();
    first.persistor.pause();

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().auth.user).toEqual({ id: 'relogin-user' });
    // Collections still merge in, but the unwritten v5 auth keeps its key.
    expect(second.store.getState().searchHistory.items).toEqual(['v5 search']);
    expect(legacyStorage.map.has('persist:root')).toBe(true);

    const third = await boot({ fileStorage, legacyStorage });
    expect(third.store.getState().auth.user).toEqual({ id: 'relogin-user' });
    expect(legacyStorage.map.has('persist:root')).toBe(true);
  });

  test('a kept persist:root does not re-merge a list the user cleared after it was written', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = legacyWithV5Auth({ user: v5User, loaded: true });
    failReads(legacyStorage, 'persist:root');

    const first = await boot({ fileStorage, legacyStorage });
    first.persistor.persist();
    first.store.dispatch({
      type: AUTH_LOGIN.SUCCESS,
      payload: { user: { id: 'relogin-user' }, timestamp: 1 },
    });
    await first.persistor.flush();
    first.persistor.pause();

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().searchHistory.items).toEqual(['v5 search']);
    expect(legacyStorage.map.has('persist:root')).toBe(true);
    second.persistor.persist();
    second.store.dispatch(clearSearchHistory());
    await second.persistor.flush();
    second.persistor.pause();

    const third = await boot({ fileStorage, legacyStorage });
    expect(third.store.getState().searchHistory.items).toEqual([]);
    expect(third.store.getState().auth.user).toEqual({ id: 'relogin-user' });
    expect(legacyStorage.map.has('persist:root')).toBe(true);
  });

  test('v4 auth arriving late, then v5 logout arriving later: v5 still wins', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = legacyWithV5Auth({ user: null, loaded: true });
    const remaining = { 'persist:root': 2, 'reduxPersist:auth': 1 };
    legacyStorage.getItem = jest.fn(async (key) => {
      if (remaining[key] > 0) {
        remaining[key] -= 1;
        throw new Error('simulated read error');
      }
      return legacyStorage.map.has(key) ? legacyStorage.map.get(key) : null;
    });

    const first = await boot({ fileStorage, legacyStorage });
    expect(first.store.getState().auth.user).toBeFalsy();

    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().auth.user).toEqual(v4User);
    expect(legacyStorage.map.has('persist:root')).toBe(true);

    const third = await boot({ fileStorage, legacyStorage });
    expect(third.store.getState().auth.user).toBeNull();
    expect(third.store.getState().auth.loggedOut).toBe(true);
    expect(legacyStorage.map.size).toBe(0);
  });

  test('without v5 auth, the v4 account is still restored and kept', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = legacyWithV5Auth(undefined);
    failReads(legacyStorage, 'persist:root');

    const first = await boot({ fileStorage, legacyStorage });
    expect(first.store.getState().auth.user).toEqual(v4User);

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().auth.user).toEqual(v4User);
    expect(second.store.getState().searchHistory.items).toEqual(['v5 search']);
    expect(legacyStorage.map.size).toBe(0);
  });
});

// PX2581-F12: the baseline and every comparison use the persisted form the
// app really writes (migrate -> REHYDRATE through the real reducers ->
// whitelist/transforms/JSON). Reducers that rewrite fields on REHYDRATE:
//   auth            rehydrated -> false, needsTokenRefresh -> false
//   bookmarkLibrary syncing/cancelRequested -> false, ownerUserId, items
//                   normalised (reset when the payload's auth has no user)
//   classifications classifying -> false, items migrated
// Runtime actions put those fields on disk on launch 1; none of them may
// make an untouched slice look user-edited on the retry.
describe('PX2581-F12: untouched slices in their real persisted form', () => {
  // eslint-disable-next-line global-require
  const rootReducer = require('../../src/common/reducers').default;
  // eslint-disable-next-line global-require
  const authActions = require('../../src/common/actions/auth');
  // eslint-disable-next-line global-require
  const { syncBookmarkLibraryStart } = require('../../src/common/actions/bookmarkLibrary');
  // eslint-disable-next-line global-require
  const { classifyStart } = require('../../src/common/actions/classifications');

  const PERSISTED = [
    'searchHistory', 'browsingHistoryIllusts', 'browsingHistoryNovels',
    'highlightTags', 'muteSettings', 'muteTags', 'muteUsers',
    'saveImageSettings', 'initialScreenSettings', 'novelSettings',
    'novelRankingSettings', 'likeButtonSettings', 'readingSettings',
    'trendingSearchSettings', 'readingProgress', 'bookmarkLibrary',
    'followingInsights', 'aiSettings', 'classifications', 'bookmarkRules',
    'entities', 'auth', 'i18n', 'theme',
  ];
  const COLLECTIONS = [
    'searchHistory', 'browsingHistoryIllusts', 'browsingHistoryNovels',
    'highlightTags', 'muteTags', 'muteUsers', 'entities',
  ];
  const V4_SLICES = [
    'saveImageSettings', 'initialScreenSettings', 'novelSettings',
    'novelRankingSettings', 'auth', 'i18n',
  ];
  const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const defaults = rootReducer(undefined, { type: '@@INIT' });
  const scalarSlices = PERSISTED.filter(
    (key) => COLLECTIONS.indexOf(key) === -1 && isPlain(defaults[key]),
  );

  const v5Slice = (key) => {
    if (key === 'auth') {
      return { user: { id: 5, refreshToken: 'r5' }, loaded: true, rehydrated: true, probeGen: 'v5' };
    }
    if (key === 'bookmarkLibrary') {
      return { ...defaults[key], ownerUserId: '5', syncing: true, probeGen: 'v5' };
    }
    if (key === 'classifications') {
      return { ...defaults[key], classifying: true, probeGen: 'v5' };
    }
    return { ...defaults[key], probeGen: 'v5' };
  };
  const v4Slice = (key) =>
    key === 'auth'
      ? {
          user: { id: 4, refreshToken: 'r4' },
          loaded: true,
          rehydrated: true,
          needsTokenRefresh: false,
          loggedOut: false,
          loading: false,
          probeGen: 'v4',
        }
      : { ...defaults[key], probeGen: 'v4' };

  test('every persisted settings slice is covered as a plain object', () => {
    expect(scalarSlices).toEqual(
      PERSISTED.filter((key) => COLLECTIONS.indexOf(key) === -1),
    );
  });

  test('late v5 values replace every untouched slice despite runtime fields written on launch 1', async () => {
    const root = { _persist: JSON.stringify({ version: 1, rehydrated: true }) };
    scalarSlices.forEach((key) => {
      root[key] = JSON.stringify(v5Slice(key));
    });
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      ['persist:root', JSON.stringify(root)],
      ...V4_SLICES.map((key) => [`reduxPersist:${key}`, JSON.stringify(v4Slice(key))]),
    ]);
    failReads(legacyStorage, 'persist:root');

    const first = await boot({ fileStorage, legacyStorage });
    expect(first.store.getState().auth.user.id).toBe(4);
    first.persistor.persist();
    first.store.dispatch(authActions.rehydrateSuccess());
    first.store.dispatch(authActions.refreshAccessTokenFailure());
    first.store.dispatch(syncBookmarkLibraryStart(4));
    first.store.dispatch(classifyStart());
    await first.persistor.flush();
    first.persistor.pause();
    const onDisk = JSON.parse(fileStorage.map.get('persist:root'));
    expect(JSON.parse(onDisk.auth)).toMatchObject({
      rehydrated: true,
      needsTokenRefresh: true,
    });
    expect(JSON.parse(onDisk.bookmarkLibrary).syncing).toBe(true);
    expect(JSON.parse(onDisk.classifications).classifying).toBe(true);

    restoreReads(legacyStorage);
    const second = await boot({ fileStorage, legacyStorage });
    const state = second.store.getState();
    const notWritten = scalarSlices.filter(
      (key) => !state[key] || state[key].probeGen !== 'v5',
    );
    expect(notWritten).toEqual([]);
    expect(state.auth.user.id).toBe(5);
    expect(state.bookmarkLibrary.ownerUserId).toBe('5');
    expect(legacyStorage.map.size).toBe(0);
  });
});

// PX-2949 (W49 weekly review M1): permanent JSON corruption on a key inside
// ENTITY_GROUP must not hold back readable peers in the group, while transient
// storage read failures must still hold back the whole group for retry.
describe('PX-2949: ENTITY_GROUP parse corruption vs transient read failure', () => {
  test('Repro A: corrupt reduxPersist:entities migrates muteUsers while keeping orphan browsingHistory out of Redux and retaining raw legacy keys across 3 launches + clear/logout', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      ['reduxPersist:entities', '{corrupt'],
      [
        'reduxPersist:muteUsers',
        JSON.stringify({ items: [{ id: 7, name: 'muted' }] }),
      ],
      ['reduxPersist:browsingHistoryIllusts', JSON.stringify({ items: [101] })],
      ['reduxPersist:browsingHistoryNovels', JSON.stringify({ items: [201] })],
      ['reduxPersist:highlightTags', JSON.stringify({ items: ['tag'] })],
    ]);

    let lastBoot;
    for (let launch = 1; launch <= 3; launch += 1) {
      // eslint-disable-next-line no-await-in-loop
      lastBoot = await boot({ fileStorage, legacyStorage });
      const state = lastBoot.store.getState();
      expect(state.muteUsers.items).toEqual([{ id: 7, name: 'muted' }]);
      expect(state.browsingHistoryIllusts.items).toEqual([]);
      expect(state.browsingHistoryNovels.items).toEqual([]);
      expect(state.highlightTags.items).toEqual(['tag']);
      expect(getBrowsingHistoryIllustsItems(state)).toEqual([]);
      expect(
        getBrowsingHistoryIllustsItems({
          ...state,
          browsingHistoryIllusts: { ...state.browsingHistoryIllusts },
        }),
      ).toEqual([]);
      expect(getBrowsingHistoryNovelsItems(state)).toEqual([]);
      expect(
        getBrowsingHistoryNovelsItems({
          ...state,
          browsingHistoryNovels: { ...state.browsingHistoryNovels },
        }),
      ).toEqual([]);
      expect(legacyStorage.map.get('reduxPersist:entities')).toBe('{corrupt');
      expect(legacyStorage.map.has('reduxPersist:browsingHistoryIllusts')).toBe(
        true,
      );
      expect(legacyStorage.map.has('reduxPersist:browsingHistoryNovels')).toBe(
        true,
      );
      expect(legacyStorage.map.has('reduxPersist:muteUsers')).toBe(false);
      expect(legacyStorage.map.has('reduxPersist:highlightTags')).toBe(false);
    }

    const persistedRoot = JSON.parse(fileStorage.map.get('persist:root'));
    expect(JSON.parse(persistedRoot.muteUsers).items).toEqual([
      { id: 7, name: 'muted' },
    ]);
    expect(JSON.parse(persistedRoot.highlightTags).items).toEqual(['tag']);
    expect(JSON.parse(persistedRoot.browsingHistoryIllusts).items).toEqual([]);
    expect(JSON.parse(persistedRoot.browsingHistoryNovels).items).toEqual([]);
    expect(pendingRecord(fileStorage)).toEqual(['reduxPersist:entities']);

    // Clearing history and logging out must not cause orphan ids to re-enter
    // Redux memory on subsequent relaunch (Devin #2 / QA-001).
    lastBoot.persistor.persist();
    lastBoot.store.dispatch(clearBrowsingHistoryIllusts());
    lastBoot.store.dispatch({ type: AUTH_LOGOUT.SUCCESS });
    await lastBoot.persistor.flush();
    lastBoot.persistor.pause();

    const afterLogout = await boot({ fileStorage, legacyStorage });
    const afterState = afterLogout.store.getState();
    expect(afterState.browsingHistoryIllusts.items).toEqual([]);
    expect(afterState.browsingHistoryNovels.items).toEqual([]);
    expect(getBrowsingHistoryIllustsItems(afterState)).toEqual([]);
    expect(
      getBrowsingHistoryIllustsItems({
        ...afterState,
        browsingHistoryIllusts: { ...afterState.browsingHistoryIllusts },
      }),
    ).toEqual([]);
    expect(legacyStorage.map.has('reduxPersist:browsingHistoryIllusts')).toBe(
      true,
    );
    expect(legacyStorage.map.get('reduxPersist:entities')).toBe('{corrupt');
  });

  test('corrupt entities with partially available file/v5 entities migrates only entity-backed browsing history ids, keeps raw legacy key, and stays cleared without logout', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      [
        'persist:root',
        JSON.stringify({
          entities: JSON.stringify({
            users: { 2: { id: 2, name: 'U2', is_followed: false } },
            illusts: { 202: { id: 202, user: 2, title: 'I202', is_bookmarked: false } },
            novels: {},
          }),
          _persist: JSON.stringify({ version: 1, rehydrated: true }),
        }),
      ],
      ['reduxPersist:entities', '{corrupt'],
      [
        'reduxPersist:browsingHistoryIllusts',
        JSON.stringify({ items: [101, 202] }),
      ],
    ]);

    await boot({ fileStorage, legacyStorage });
    const second = await boot({ fileStorage, legacyStorage });
    const state = second.store.getState();
    expect(state.browsingHistoryIllusts.items).toEqual([202]);
    expect(getBrowsingHistoryIllustsItems(state).map((i) => i.id)).toEqual([
      202,
    ]);
    expect(
      getBrowsingHistoryIllustsItems({
        ...state,
        browsingHistoryIllusts: { ...state.browsingHistoryIllusts },
      }).map((i) => i.id),
    ).toEqual([202]);
    expect(legacyStorage.map.has('reduxPersist:browsingHistoryIllusts')).toBe(
      true,
    );
    expect(legacyStorage.map.get('reduxPersist:entities')).toBe('{corrupt');

    // Clear browsing history WITHOUT logging out: state.entities reference does
    // not change, yet the previously merged id 202 must not resurrect on launch 3.
    second.persistor.persist();
    second.store.dispatch(clearBrowsingHistoryIllusts());
    await second.persistor.flush();
    second.persistor.pause();

    const third = await boot({ fileStorage, legacyStorage });
    expect(third.store.getState().browsingHistoryIllusts.items).toEqual([]);
    expect(getBrowsingHistoryIllustsItems(third.store.getState())).toEqual([]);
    expect(legacyStorage.map.has('reduxPersist:browsingHistoryIllusts')).toBe(
      true,
    );
  });

  test('PX-2952: cleared history does not replay quarantined v4 IDs after cached entities appear', async () => {
    const fileStorage = createInMemoryKv();
    const illustKey = 'reduxPersist:browsingHistoryIllusts';
    const novelKey = 'reduxPersist:browsingHistoryNovels';
    const rawHistory = JSON.stringify({ items: [101] });
    const legacyStorage = createInMemoryKv([
      ['reduxPersist:entities', '{corrupt'],
      [illustKey, rawHistory],
      [novelKey, rawHistory],
      ['reduxPersist:highlightTags', JSON.stringify({ items: ['seed'] })],
    ]);

    const first = await boot({ fileStorage, legacyStorage });
    expect(first.store.getState().browsingHistoryIllusts.items).toEqual([]);
    expect(first.store.getState().browsingHistoryNovels.items).toEqual([]);

    first.persistor.persist();
    first.store.dispatch(addBrowsingHistoryIllusts(101));
    first.store.dispatch(clearBrowsingHistoryIllusts());
    await first.persistor.flush();
    first.persistor.pause();

    // Model the exact restart inputs: history is cleared on disk while a
    // pre-existing entities cache can now resolve the otherwise orphan IDs.
    const persisted = JSON.parse(fileStorage.map.get('persist:root'));
    persisted.entities = JSON.stringify({
      users: { 1: { id: 1, name: 'U1' } },
      illusts: { 101: { id: 101, user: 1, title: 'I101' } },
      novels: { 101: { id: 101, user: 1, title: 'N101' } },
    });
    fileStorage.map.set('persist:root', JSON.stringify(persisted));

    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().browsingHistoryIllusts.items).toEqual([]);
    expect(second.store.getState().browsingHistoryNovels.items).toEqual([]);
    expect(legacyStorage.map.get(illustKey)).toBe(rawHistory);
    expect(legacyStorage.map.get(novelKey)).toBe(rawHistory);
    expect(legacyStorage.map.get('reduxPersist:entities')).toBe('{corrupt');

    // An explicit new visit can still record the very same numeric ID.
    second.store.dispatch(addBrowsingHistoryIllusts(101));
    expect(second.store.getState().browsingHistoryIllusts.items).toEqual([101]);
    expect(second.store.getState().browsingHistoryNovels.items).toEqual([]);
  });

  test('PX-2952: a failed quarantine write does not replay retained IDs after entities recovery', async () => {
    const fileStorage = createInMemoryKv();
    const oldSetItem = fileStorage.setItem;
    fileStorage.setItem = jest.fn(async (key, value) => {
      if (key !== 'pxviewLegacyV4HistoryQuarantine') {
        await oldSetItem(key, value);
      }
    });
    const historyKey = 'reduxPersist:browsingHistoryIllusts';
    const history = JSON.stringify({ items: [101] });
    const legacyStorage = createInMemoryKv([
      ['reduxPersist:entities', '{corrupt'],
      [historyKey, history],
      ['reduxPersist:highlightTags', JSON.stringify({ items: ['seed'] })],
    ]);
    await boot({ fileStorage, legacyStorage });
    expect(pendingRecord(fileStorage)).toContain('reduxPersist:entities');

    const stored = JSON.parse(fileStorage.map.get('persist:root'));
    stored.entities = JSON.stringify({
      users: { 1: { id: 1, name: 'U1' } },
      illusts: { 101: { id: 101, user: 1, title: 'I101' } },
      novels: {},
    });
    fileStorage.map.set('persist:root', JSON.stringify(stored));
    // The raw entities key may become readable too; only the proven orphan
    // is kept out. A genuine transient entities read is covered separately.
    legacyStorage.map.set('reduxPersist:entities', stored.entities);

    // A failed pending receipt read must not undo its fallback quarantine.
    const readItem = fileStorage.getItem;
    fileStorage.getItem = jest.fn(async (key) => {
      if (key === LEGACY_PENDING_KEY) {
        throw new Error('simulated pending receipt read failure');
      }
      return readItem(key);
    });
    const withoutReceipt = await boot({ fileStorage, legacyStorage });
    expect(withoutReceipt.store.getState().browsingHistoryIllusts.items).toEqual([]);
    expect(legacyStorage.map.get(historyKey)).toBe(history);

    fileStorage.getItem = readItem;
    const after = await boot({ fileStorage, legacyStorage });
    expect(after.store.getState().browsingHistoryIllusts.items).toEqual([]);
    expect(legacyStorage.map.get(historyKey)).toBe(history);
  });

  test('PX-3458: a late baseline read cannot overwrite the file after startup timed out', async () => {
    jest.useFakeTimers();
    try {
      const root = JSON.stringify({ theme: JSON.stringify({ name: 'dark' }) });
      const fileStorage = createInMemoryKv([['persist:root', root]]);
      const legacyStorage = createInMemoryKv(legacyEntries());
      const before = [...legacyStorage.map];
      const read = fileStorage.getItem;
      let release;
      fileStorage.getItem = jest.fn((key) =>
        key === LEGACY_BASELINE_KEY
          ? new Promise((resolve) => { release = resolve; })
          : read(key));
      const app = configureStore({
        fileStorage, legacyStorage, fileSystem: createFakeFs(fileStorage.map), runSagas: false,
      });
      await jest.advanceTimersByTimeAsync(0);
      expect(release).toEqual(expect.any(Function));
      await jest.advanceTimersByTimeAsync(15001);
      await app.persistor.legacyCleanupPromise;
      // The receipt was absent, not corrupt, but this healthy answer is too late.
      release(null);
      await jest.advanceTimersByTimeAsync(0);
      app.store.dispatch(addSearchHistory('after-timeout'));
      await app.persistor.flush();
      expect(fileStorage.map.get('persist:root')).toBe(root);
      expect(fileStorage.setItem).not.toHaveBeenCalled();
      expect([...legacyStorage.map]).toEqual(before);
      app.persistor.pause();
    } finally {
      jest.useRealTimers();
    }
  });

  test.each(['read failure', 'invalid JSON', 'empty text', 'invalid ID list'])(
    'PX-3458: preserves the cleared file and raw history on %s, then retries',
    async (fault) => {
      const slice = 'browsingHistoryIllusts';
      const historyKey = `reduxPersist:${slice}`;
      const quarantine = 'pxviewLegacyV4HistoryQuarantine';
      const legacyItems = JSON.stringify({ items: [101, 202, 303] });
      const entities = {
        users: { 1: { id: 1 } },
        illusts: {
          101: { id: 101, user: 1 }, 202: { id: 202, user: 1 },
          303: { id: 303, user: 1 },
        },
        novels: {},
      };
      const root = JSON.stringify({
        entities: JSON.stringify(entities), [slice]: JSON.stringify({ items: [] }),
        _persist: JSON.stringify({ version: 1, rehydrated: true }),
      });
      const baseline = JSON.stringify({ _v4HistoryWritten: { [slice]: ['202'] } });
      const fileStorage = createInMemoryKv([
        ['persist:root', root], [LEGACY_BASELINE_KEY, baseline],
        [LEGACY_PENDING_KEY, JSON.stringify(['reduxPersist:entities'])],
        [quarantine, JSON.stringify([`${slice}:101`])],
      ]);
      const legacyStorage = createInMemoryKv([
        ['reduxPersist:entities', JSON.stringify(entities)], [historyKey, legacyItems],
      ]);
      if (fault === 'read failure') failReads(fileStorage, LEGACY_BASELINE_KEY);
      else fileStorage.map.set(LEGACY_BASELINE_KEY, {
        'invalid JSON': '{broken', 'empty text': '',
        'invalid ID list': '{"_v4HistoryWritten":{"browsingHistoryIllusts":false}}',
      }[fault]);
      const before = [...fileStorage.map];
      const blocked = await boot({ fileStorage, legacyStorage });
      await blocked.persistor.flush();
      expect(blocked.store.getState()[slice].items).toEqual([]);
      expect([...fileStorage.map]).toEqual(before);
      expect(fileStorage.setItem).not.toHaveBeenCalled();
      expect(legacyStorage.getItem).not.toHaveBeenCalled();
      expect(legacyStorage.removeItem).not.toHaveBeenCalled();
      expect(legacyStorage.removeMany).not.toHaveBeenCalled();
      expect(legacyStorage.map.get(historyKey)).toBe(legacyItems);

      restoreReads(fileStorage);
      fileStorage.map.set(LEGACY_BASELINE_KEY, baseline);
      const healthy = await boot({ fileStorage, legacyStorage });
      expect(healthy.store.getState()[slice].items).toEqual([303]);
      expect(legacyStorage.map.get(historyKey)).toBe(legacyItems);
    },
  );

  test('PX-2952: prior verified v4 history remains cleared after entities repair on upgrade', async () => {
    const entities = {
      users: { 1: { id: 1, name: 'U1' } },
      illusts: { 202: { id: 202, user: 1, title: 'I202' } },
      novels: {},
    };
    const legacyStorage = createInMemoryKv([
      ['reduxPersist:entities', JSON.stringify(entities)],
      [
        'reduxPersist:browsingHistoryIllusts',
        JSON.stringify({ items: [202] }),
      ],
    ]);
    const fileStorage = createInMemoryKv([
      [
        'persist:root',
        JSON.stringify({
          entities: JSON.stringify(entities),
          browsingHistoryIllusts: JSON.stringify({ items: [] }),
          _persist: JSON.stringify({ version: 1, rehydrated: true }),
        }),
      ],
      [LEGACY_PENDING_KEY, JSON.stringify(['reduxPersist:entities'])],
      [
        LEGACY_BASELINE_KEY,
        JSON.stringify({ _v4HistoryWritten: { browsingHistoryIllusts: ['202'] } }),
      ],
    ]);
    const after = await boot({ fileStorage, legacyStorage });
    expect(after.store.getState().browsingHistoryIllusts.items).toEqual([]);
  });

  test('kept persist:root with entities already in _v5Written does not leak orphan v4 browsing history id back into memory after clear and logout', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      [
        'persist:root',
        JSON.stringify({
          novelSettings: JSON.stringify({ fontSize: 18, lineHeight: 1.5 }),
          entities: JSON.stringify({
            users: { 2: { id: 2, name: 'U2', is_followed: false } },
            illusts: { 202: { id: 202, user: 2, title: 'I202', is_bookmarked: false } },
            novels: {},
          }),
          _persist: JSON.stringify({ version: 1, rehydrated: true }),
        }),
      ],
      ['reduxPersist:entities', '{corrupt'],
      [
        'reduxPersist:browsingHistoryIllusts',
        JSON.stringify({ items: [101, 202] }),
      ],
    ]);
    failReads(legacyStorage, 'persist:root', 1);

    const first = await boot({ fileStorage, legacyStorage });
    first.persistor.persist();
    first.store.dispatch(setNovelSettings({ fontSize: 22, lineHeight: 1.4 }));
    await first.persistor.flush();
    first.persistor.pause();

    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().browsingHistoryIllusts.items).toEqual([202]);
    expect(legacyStorage.map.has('persist:root')).toBe(true);

    second.persistor.persist();
    second.store.dispatch(clearBrowsingHistoryIllusts());
    second.store.dispatch({ type: AUTH_LOGOUT.SUCCESS });
    await second.persistor.flush();
    second.persistor.pause();

    const third = await boot({ fileStorage, legacyStorage });
    const thirdState = third.store.getState();
    expect(thirdState.browsingHistoryIllusts.items).toEqual([]);
    expect(thirdState.entities.illusts).toEqual({});
    expect(getBrowsingHistoryIllustsItems(thirdState)).toEqual([]);
  });

  test('transient entities read failure that recovers on launch 2 does not misclassify entities as still pending or leak reduxPersist:browsingHistoryIllusts', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      ['reduxPersist:highlightTags', JSON.stringify({ items: ['tag'] })],
      [
        'reduxPersist:entities',
        JSON.stringify({
          users: { 7: { id: 7, name: 'U7', profile_image_urls: {}, is_followed: false } },
          illusts: { 101: { id: 101, user: 7, title: 'I101', is_bookmarked: false } },
          novels: {},
        }),
      ],
      ['reduxPersist:browsingHistoryIllusts', JSON.stringify({ items: [101] })],
    ]);
    failReads(legacyStorage, 'reduxPersist:entities', 1);

    await boot({ fileStorage, legacyStorage });
    expect(legacyStorage.map.has('reduxPersist:entities')).toBe(true);
    expect(legacyStorage.map.has('reduxPersist:browsingHistoryIllusts')).toBe(
      true,
    );

    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().browsingHistoryIllusts.items).toEqual([101]);
    expect(legacyStorage.map.size).toBe(0);
    expect(pendingRecord(fileStorage)).toBeNull();
  });

  test('transient read failure inside ENTITY_GROUP still holds back the whole group until recovery', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      ['reduxPersist:highlightTags', JSON.stringify({ items: ['tag'] })],
      [
        'reduxPersist:entities',
        JSON.stringify({
          users: { 7: { id: 7, name: 'muted', profile_image_urls: {} } },
          illusts: { 101: { id: 101, user: 7, title: 'I101' } },
          novels: { 201: { id: 201, user: 7, title: 'N201' } },
        }),
      ],
      ['reduxPersist:muteUsers', JSON.stringify({ items: [7] })],
      ['reduxPersist:browsingHistoryIllusts', JSON.stringify({ items: [101] })],
      ['reduxPersist:browsingHistoryNovels', JSON.stringify({ items: [201] })],
    ]);
    failReads(legacyStorage, 'reduxPersist:entities', 1);

    const first = await boot({ fileStorage, legacyStorage });
    expect(first.store.getState().highlightTags.items).toEqual(['tag']);
    expect(first.store.getState().muteUsers.items).toEqual([]);
    expect(first.store.getState().browsingHistoryIllusts.items).toEqual([]);
    expect(first.store.getState().browsingHistoryNovels.items).toEqual([]);
    expect(legacyStorage.map.has('reduxPersist:highlightTags')).toBe(false);
    expect(legacyStorage.map.has('reduxPersist:entities')).toBe(true);
    expect(legacyStorage.map.has('reduxPersist:muteUsers')).toBe(true);
    expect(legacyStorage.map.has('reduxPersist:browsingHistoryIllusts')).toBe(
      true,
    );
    expect(legacyStorage.map.has('reduxPersist:browsingHistoryNovels')).toBe(
      true,
    );
    expect(pendingRecord(fileStorage)).toEqual([
      'reduxPersist:browsingHistoryIllusts',
      'reduxPersist:browsingHistoryNovels',
      'reduxPersist:entities',
      'reduxPersist:muteUsers',
    ]);

    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().muteUsers.items).toEqual([
      { id: 7, name: 'muted', profile_image_urls: {} },
    ]);
    expect(second.store.getState().browsingHistoryIllusts.items).toEqual([101]);
    expect(second.store.getState().browsingHistoryNovels.items).toEqual([201]);
    expect(second.store.getState().entities.illusts[101].title).toBe('I101');
    expect(second.store.getState().entities.novels[201].title).toBe('N201');
    expect(legacyStorage.map.size).toBe(0);
    expect(pendingRecord(fileStorage)).toBeNull();
  });

  test('corrupt browsingHistoryIllusts migrates intact entities and muteUsers while retaining corrupt legacy key', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      [
        'reduxPersist:entities',
        JSON.stringify({
          users: { 5: { id: 5, name: 'U5', profile_image_urls: {} } },
          illusts: {},
          novels: {},
        }),
      ],
      ['reduxPersist:muteUsers', JSON.stringify({ items: [5] })],
      ['reduxPersist:browsingHistoryIllusts', '{corrupt'],
    ]);

    const first = await boot({ fileStorage, legacyStorage });
    expect(first.store.getState().muteUsers.items).toEqual([
      { id: 5, name: 'U5', profile_image_urls: {} },
    ]);
    expect(first.store.getState().entities.users[5]).toEqual({
      id: 5,
      name: 'U5',
      profile_image_urls: {},
    });
    expect(first.store.getState().browsingHistoryIllusts.items).toEqual([]);
    expect(legacyStorage.map.has('reduxPersist:entities')).toBe(false);
    expect(legacyStorage.map.has('reduxPersist:muteUsers')).toBe(false);
    expect(
      legacyStorage.map.get('reduxPersist:browsingHistoryIllusts'),
    ).toBe('{corrupt');
    expect(pendingRecord(fileStorage)).toEqual([
      'reduxPersist:browsingHistoryIllusts',
    ]);

    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().muteUsers.items).toEqual([
      { id: 5, name: 'U5', profile_image_urls: {} },
    ]);
    expect(second.store.getState().entities.users[5]).toEqual({
      id: 5,
      name: 'U5',
      profile_image_urls: {},
    });
    expect(
      legacyStorage.map.get('reduxPersist:browsingHistoryIllusts'),
    ).toBe('{corrupt');
  });

  test('corrupt browsingHistoryIllusts with extra unreferenced entities.illusts still migrates and cleans muteUsers without deleting trimmed entities', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      [
        'reduxPersist:entities',
        JSON.stringify({
          users: {
            5: { id: 5, name: 'U5', profile_image_urls: {} },
            9: { id: 9, name: 'U9', profile_image_urls: {} },
          },
          illusts: { 101: { id: 101, user: 9, title: 'I101' } },
          novels: {},
        }),
      ],
      ['reduxPersist:muteUsers', JSON.stringify({ items: [5] })],
      ['reduxPersist:browsingHistoryIllusts', '{corrupt'],
    ]);

    const first = await boot({ fileStorage, legacyStorage });
    expect(first.store.getState().muteUsers.items).toEqual([
      { id: 5, name: 'U5', profile_image_urls: {} },
    ]);
    expect(legacyStorage.map.has('reduxPersist:muteUsers')).toBe(false);
    expect(legacyStorage.map.has('reduxPersist:entities')).toBe(true);
    expect(
      legacyStorage.map.get('reduxPersist:browsingHistoryIllusts'),
    ).toBe('{corrupt');

    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().muteUsers.items).toEqual([
      { id: 5, name: 'U5', profile_image_urls: {} },
    ]);
    expect(
      legacyStorage.map.get('reduxPersist:browsingHistoryIllusts'),
    ).toBe('{corrupt');
  });

  test('corrupt entities with raw v4 numeric muteUsers ids does not silently delete reduxPersist:muteUsers', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      ['reduxPersist:entities', '{corrupt'],
      ['reduxPersist:muteUsers', JSON.stringify({ items: [7] })],
      ['reduxPersist:highlightTags', JSON.stringify({ items: ['tag'] })],
    ]);

    const first = await boot({ fileStorage, legacyStorage });
    expect(first.store.getState().highlightTags.items).toEqual(['tag']);
    expect(first.store.getState().muteUsers.items).toEqual([]);
    expect(legacyStorage.map.has('reduxPersist:highlightTags')).toBe(false);
    expect(legacyStorage.map.has('reduxPersist:muteUsers')).toBe(true);
    expect(legacyStorage.map.get('reduxPersist:entities')).toBe('{corrupt');
  });

  test('corrupt entities + unverified v4 keys do not block retried v5 persist:root confirmation or baseline patch', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      [
        'persist:root',
        JSON.stringify({
          theme: JSON.stringify({ name: 'dark' }),
          searchHistory: JSON.stringify({ items: ['v5 search'] }),
          _persist: JSON.stringify({ version: 1, rehydrated: true }),
        }),
      ],
      ['reduxPersist:entities', '{corrupt'],
      ['reduxPersist:muteUsers', JSON.stringify({ items: [7] })],
      ['reduxPersist:browsingHistoryIllusts', JSON.stringify({ items: [101] })],
    ]);
    failReads(legacyStorage, 'persist:root', 1);

    const first = await boot({ fileStorage, legacyStorage });
    expect(first.store.getState().browsingHistoryIllusts.items).toEqual([]);
    expect(legacyStorage.map.has('persist:root')).toBe(true);
    expect(legacyStorage.map.has('reduxPersist:muteUsers')).toBe(true);
    expect(legacyStorage.map.has('reduxPersist:browsingHistoryIllusts')).toBe(
      true,
    );

    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().theme).toEqual({ name: 'dark' });
    expect(second.store.getState().searchHistory.items).toEqual(['v5 search']);
    expect(second.store.getState().browsingHistoryIllusts.items).toEqual([]);
    expect(legacyStorage.map.has('persist:root')).toBe(false);

    second.persistor.persist();
    second.store.dispatch(clearSearchHistory());
    await second.persistor.flush();
    second.persistor.pause();

    const third = await boot({ fileStorage, legacyStorage });
    expect(third.store.getState().searchHistory.items).toEqual([]);
    expect(third.store.getState().theme).toEqual({ name: 'dark' });
    expect(legacyStorage.map.get('reduxPersist:entities')).toBe('{corrupt');
    expect(legacyStorage.map.has('reduxPersist:muteUsers')).toBe(true);
    expect(legacyStorage.map.has('reduxPersist:browsingHistoryIllusts')).toBe(
      true,
    );
  });

  test('corrupt entities combined with transient muteUsers failure holds back group until muteUsers recovers', async () => {
    const fileStorage = createInMemoryKv();
    const legacyStorage = createInMemoryKv([
      ['reduxPersist:entities', '{corrupt'],
      [
        'reduxPersist:muteUsers',
        JSON.stringify({ items: [{ id: 7, name: 'muted' }] }),
      ],
      ['reduxPersist:browsingHistoryIllusts', JSON.stringify({ items: [101] })],
      ['reduxPersist:highlightTags', JSON.stringify({ items: ['tag'] })],
    ]);
    failReads(legacyStorage, 'reduxPersist:muteUsers', 1);

    const first = await boot({ fileStorage, legacyStorage });
    expect(first.store.getState().highlightTags.items).toEqual(['tag']);
    expect(first.store.getState().muteUsers.items).toEqual([]);
    expect(first.store.getState().browsingHistoryIllusts.items).toEqual([]);
    expect(legacyStorage.map.has('reduxPersist:highlightTags')).toBe(false);
    expect(legacyStorage.map.has('reduxPersist:muteUsers')).toBe(true);
    expect(legacyStorage.map.has('reduxPersist:browsingHistoryIllusts')).toBe(
      true,
    );
    expect(legacyStorage.map.get('reduxPersist:entities')).toBe('{corrupt');

    const second = await boot({ fileStorage, legacyStorage });
    expect(second.store.getState().muteUsers.items).toEqual([
      { id: 7, name: 'muted' },
    ]);
    expect(second.store.getState().browsingHistoryIllusts.items).toEqual([]);
    expect(legacyStorage.map.has('reduxPersist:muteUsers')).toBe(false);
    expect(legacyStorage.map.has('reduxPersist:browsingHistoryIllusts')).toBe(
      true,
    );
    expect(legacyStorage.map.get('reduxPersist:entities')).toBe('{corrupt');
    expect(pendingRecord(fileStorage)).toEqual([
      'reduxPersist:browsingHistoryIllusts',
      'reduxPersist:entities',
    ]);
  });
});
