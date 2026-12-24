// The app state lives in one file. These specs run the real store and the real
// redux-persist-filesystem-storage on a fake native file system that behaves
// as react-native-blob-util does on Android: a write empties the file first,
// writes may overlap, and a move deletes its target before the rename.
import { Alert, AppState, Platform } from 'react-native';
import RNFetchBlob from 'react-native-blob-util';
import FileSystemStorage from 'redux-persist-filesystem-storage';
import createSafeFileStorage from '../../src/common/store/safeFileStorage';
import {
  addSearchHistory,
  clearSearchHistory,
} from '../../src/common/actions/searchHistory';
import { logout } from '../../src/common/actions/auth';
import { setProperties as setNovelSettings } from '../../src/common/actions/novelSettings';
import {
  addBrowsingHistoryIllusts,
  clearBrowsingHistoryIllusts,
} from '../../src/common/actions/browsingHistoryIllusts';
import { addBrowsingHistoryNovels } from '../../src/common/actions/browsingHistoryNovels';
import {
  AUTH_LOGIN,
  BOOKMARK_ILLUST,
  READING_PROGRESS,
} from '../../src/common/constants/actionTypes';
import en from '../../src/common/constants/strings/en.json';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getAllKeys: jest.fn(() => Promise.resolve([])),
  getItem: jest.fn(() => Promise.resolve(null)),
  removeMany: jest.fn(() => Promise.resolve()),
}));
jest.mock('react-native-offline', () => ({
  createNetworkMiddleware: () => () => (next) => next,
  reducer: (state = { isConnected: true }) => state,
}));
jest.mock('../../src/common/helpers/i18n', () => ({
  ...jest.requireActual('../../src/common/constants/strings/en.json'),
  getLanguage: () => 'en',
  setLanguage: () => {},
}));

// eslint-disable-next-line global-require
const configureStore = require('../../src/common/store/configureStore')
  .default;

const ROOT = '/persistStore/persist-root';
const ROOT_TEMP = `${ROOT}.tmp`;
const WRITE_MS = 40;

const originalPlatform = Platform.OS;
const originalFs = { ...RNFetchBlob.fs };
const originalAppState = AppState.currentState;

let files;
let writes;
let moves;
let running;
let maxRunning;
let failWrites;
let dieDuringMove;

const writeAt = (path, offset, chunk) => {
  const content = files.get(path) || '';
  files.set(
    path,
    content.slice(0, offset).padEnd(offset, '\0') +
      chunk +
      content.slice(offset + chunk.length),
  );
};

const androidFs = {
  exists: async (path) => path === '/persistStore' || files.has(path),
  ls: async () =>
    Array.from(files.keys()).map((path) => path.slice('/persistStore/'.length)),
  readFile: async (path) => {
    if (!files.has(path)) {
      throw new Error(`ENOENT ${path}`);
    }
    return files.get(path);
  },
  unlink: async (path) => {
    files.delete(path);
  },
  writeFile: (path, text) =>
    new Promise((resolve, reject) => {
      const half = Math.ceil(text.length / 2);
      writes.push({ path, text });
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      files.set(path, '');
      setTimeout(() => writeAt(path, 0, text.slice(0, half)), WRITE_MS / 2);
      setTimeout(() => {
        running -= 1;
        if (failWrites) {
          reject(new Error('ENOSPC'));
          return;
        }
        writeAt(path, half, text.slice(half));
        resolve(text.length);
      }, WRITE_MS);
    }),
  mv: async (path, dest) => {
    moves.push(dest);
    if (!files.has(path)) {
      throw new Error(`Source file at path \`${path}\` does not exist`);
    }
    files.delete(dest);
    if (dieDuringMove) {
      await new Promise(() => {});
    }
    files.set(dest, files.get(path));
    files.delete(path);
  },
};

const tick = (ms) => jest.advanceTimersByTimeAsync(ms);

const launch = async (options) => {
  AppState.addEventListener.mockClear();
  const app = configureStore({ runSagas: false, ...options });
  let ready = false;
  app.persistor.legacyCleanupPromise.then(() => {
    ready = true;
  });
  while (!ready) {
    // eslint-disable-next-line no-await-in-loop
    await tick(10);
  }
  return app;
};

// The next reads of the file fail although it is there. Returns a function that
// makes it readable again.
const failReads = (path, times = Infinity) => {
  const read = RNFetchBlob.fs.readFile;
  let remaining = times;
  RNFetchBlob.fs.readFile = async (target, ...args) => {
    if (target === path && remaining > 0) {
      remaining -= 1;
      throw new Error('EMFILE');
    }
    return read(target, ...args);
  };
  return () => {
    remaining = 0;
  };
};

// Nothing that was still going on, native or JS, ever finishes.
const kill = () => {
  jest.clearAllTimers();
  running = 0;
  dieDuringMove = false;
};

const emitAppState = (state) =>
  AppState.addEventListener.mock.calls
    .filter(([event]) => event === 'change')
    .forEach(([, listener]) => listener(state));

const savedSlice = (name) => JSON.parse(JSON.parse(files.get(ROOT))[name]);
const history = ({ store }) => store.getState().searchHistory.items;

const login = {
  type: AUTH_LOGIN.SUCCESS,
  payload: {
    user: { id: '7', name: 'Artist', accessToken: 'token' },
    timestamp: 1,
  },
};

// A launch that logged in, saved everything and has been idle for a while.
const launchLoggedIn = async () => {
  const app = await launch();
  app.store.dispatch(login);
  app.store.dispatch(addSearchHistory('first'));
  await tick(5000);
  return app;
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  files = new Map();
  writes = [];
  moves = [];
  running = 0;
  maxRunning = 0;
  failWrites = false;
  dieDuringMove = false;
  Object.assign(RNFetchBlob.fs, androidFs);
  Platform.OS = 'android';
});

afterEach(() => {
  kill();
  jest.useRealTimers();
  jest.restoreAllMocks();
  delete RNFetchBlob.fs.mv;
  delete RNFetchBlob.fs.ls;
  delete RNFetchBlob.fs.stat;
  Object.assign(RNFetchBlob.fs, originalFs);
  Platform.OS = originalPlatform;
  AppState.currentState = originalAppState;
});

describe('app state file on Android', () => {
  test('overlapping saves do not corrupt it', async () => {
    const { store } = await launchLoggedIn();
    writes = [];
    maxRunning = 0;

    // A long state right before a short one: written in place at the same
    // time, the end of the long text would stay behind the short one.
    store.dispatch(addSearchHistory('x'.repeat(5000)));
    await tick(WRITE_MS / 4);
    store.dispatch(clearSearchHistory());
    await tick(WRITE_MS / 4);
    store.dispatch(addSearchHistory('latest'));
    await tick(5000);

    expect(maxRunning).toBe(1);
    expect(savedSlice('searchHistory').items).toEqual(['latest']);
    kill();
    const next = await launch();
    expect(next.store.getState().auth.user.id).toBe('7');
    expect(history(next)).toEqual(['latest']);
  });

  test('an app killed while saving keeps the state saved before', async () => {
    const { store } = await launchLoggedIn();
    store.dispatch(addSearchHistory('second'));
    await tick(WRITE_MS * 0.75);
    expect(running).toBe(1);
    kill();

    const next = await launch();
    expect(next.store.getState().auth.user.id).toBe('7');
    expect(history(next)).toEqual(['first']);
  });

  test('an app killed between the write and the move keeps the new state', async () => {
    const { store } = await launchLoggedIn();
    dieDuringMove = true;
    store.dispatch(addSearchHistory('second'));
    await tick(5000);
    expect(files.has(ROOT)).toBe(false);
    kill();

    const next = await launch();
    expect(next.store.getState().auth.user.id).toBe('7');
    expect(history(next)).toEqual(['second', 'first']);
    await tick(5000);
    expect(savedSlice('searchHistory').items).toEqual(['second', 'first']);
    expect(files.has(ROOT_TEMP)).toBe(false);
  });

  test('a corrupted file is replaced by a complete temporary one, also when the app is killed again', async () => {
    await launchLoggedIn();
    kill();
    files.set(ROOT_TEMP, files.get(ROOT));
    files.set(ROOT, `${files.get(ROOT)}tail of an overlapping write`);

    const app = configureStore({ runSagas: false });
    // Killed as soon as the first save after the start is half done.
    writes = [];
    while (!writes.some(({ path }) => path === ROOT_TEMP)) {
      // eslint-disable-next-line no-await-in-loop
      await tick(1);
    }
    await tick(WRITE_MS * 0.75);
    expect(history(app)).toEqual(['first']);
    kill();

    const next = await launch();
    expect(next.store.getState().auth.user.id).toBe('7');
    expect(history(next)).toEqual(['first']);
  });

  test('a complete file wins over a temporary one left by an older crash', async () => {
    const { store } = await launchLoggedIn();
    const older = files.get(ROOT);
    store.dispatch(addSearchHistory('newer'));
    await tick(5000);
    kill();
    files.set(ROOT_TEMP, older);

    const next = await launch();
    expect(history(next)).toEqual(['newer', 'first']);
    await tick(5000);
    expect(files.has(ROOT_TEMP)).toBe(false);
    expect(savedSlice('searchHistory').items).toEqual(['newer', 'first']);
  });

  test('reads the file of the previous app version, written without a temporary one', async () => {
    files.set(
      ROOT,
      JSON.stringify({
        auth: JSON.stringify({ user: { id: '9' } }),
        searchHistory: JSON.stringify({ items: ['old'] }),
        _persist: JSON.stringify({ version: 1, rehydrated: true }),
      }),
    );

    const app = await launch();
    expect(app.store.getState().auth.user.id).toBe('9');
    expect(history(app)).toEqual(['old']);
  });

  // Puts the state that launchLoggedIn saved where the case wants it.
  const unreadableFiles = [
    ['the file', ROOT, () => {}],
    [
      'the file, next to an older temporary one',
      ROOT,
      () =>
        files.set(
          ROOT_TEMP,
          JSON.stringify({ searchHistory: '{"items":["older"]}' }),
        ),
    ],
    [
      'the temporary file, when it is the only copy',
      ROOT_TEMP,
      () => {
        files.set(ROOT_TEMP, files.get(ROOT));
        files.delete(ROOT);
      },
    ],
  ];

  test.each(unreadableFiles)(
    'one failed read loses nothing: %s',
    async (_name, path, arrange) => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      await launchLoggedIn();
      kill();
      arrange();
      failReads(path, 1);

      const app = await launch();
      expect(app.store.getState().auth.user.id).toBe('7');
      expect(history(app)).toEqual(['first']);
      expect(alert).not.toHaveBeenCalled();
      app.store.dispatch(addSearchHistory('second'));
      await tick(5000);
      expect(savedSlice('searchHistory').items).toEqual(['second', 'first']);
    },
  );

  test.each(unreadableFiles)(
    'nothing is saved in a session that could not read the state, the next one has it: %s',
    async (_name, path, arrange) => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      await launchLoggedIn();
      kill();
      arrange();
      const before = Array.from(files.entries());
      const makeReadable = failReads(path);
      writes = [];
      moves = [];

      const app = await launch();
      expect(alert.mock.calls).toEqual([
        [en.savedStateLoadError, en.savedStateLoadErrorInfo, expect.any(Array)],
      ]);
      app.store.dispatch(addSearchHistory('not kept'));
      await tick(5000);
      // Also when the file can be read again before the app is closed.
      makeReadable();
      app.store.dispatch(addSearchHistory('not kept either'));
      emitAppState('background');
      await tick(5000);
      expect(writes).toEqual([]);
      expect(moves).toEqual([]);
      expect(Array.from(files.entries())).toEqual(before);
      kill();

      const next = await launch();
      expect(next.store.getState().auth.user.id).toBe('7');
      expect(history(next)).toEqual(['first']);
      next.store.dispatch(addSearchHistory('second'));
      await tick(5000);
      expect(savedSlice('searchHistory').items).toEqual(['second', 'first']);
      expect(alert).toHaveBeenCalledTimes(1);
    },
  );

  test('the notice waits until the app is in the foreground, where Android shows it', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await launchLoggedIn();
    kill();
    failReads(ROOT);
    AppState.currentState = 'background';

    await launch();
    expect(alert).not.toHaveBeenCalled();
    emitAppState('active');
    expect(alert.mock.calls).toEqual([
      [en.savedStateLoadError, en.savedStateLoadErrorInfo, expect.any(Array)],
    ]);
  });

  // The state is in memory only after `ms`, as on a device that is very slow.
  const slowReads = (ms) => {
    const read = RNFetchBlob.fs.readFile;
    RNFetchBlob.fs.readFile = async (path, ...args) => {
      if (path === ROOT) {
        await new Promise((resolve) => setTimeout(resolve, ms));
      }
      return read(path, ...args);
    };
  };

  test('a slow read is waited for, and the session saves as usual', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await launchLoggedIn();
    kill();
    slowReads(30000);

    const app = await launch();
    expect(history(app)).toEqual(['first']);
    expect(alert).not.toHaveBeenCalled();
    app.store.dispatch(addSearchHistory('second'));
    await tick(5000);
    expect(savedSlice('searchHistory').items).toEqual(['second', 'first']);
  });

  test('a read that ends after the app gave up on it does not let the defaults be saved', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    // redux-persist reports the late result in development.
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await launchLoggedIn();
    kill();
    const before = files.get(ROOT);
    slowReads(90000);
    writes = [];

    const app = await launch();
    expect(alert).toHaveBeenCalledTimes(1);
    app.store.dispatch(addSearchHistory('not kept'));
    await tick(60000);
    app.store.dispatch(addSearchHistory('not kept either'));
    await tick(5000);
    expect(writes).toEqual([]);
    expect(files.get(ROOT)).toBe(before);
  });

  test('a failed check for the directory does not make it a first start', async () => {
    await launchLoggedIn();
    kill();
    const { exists } = RNFetchBlob.fs;
    RNFetchBlob.fs.exists = async (path) => {
      if (path === '/persistStore') {
        throw new Error('EUNSPECIFIED');
      }
      return exists(path);
    };

    const app = await launch();
    expect(app.store.getState().auth.user.id).toBe('7');
    expect(history(app)).toEqual(['first']);
  });

  test.each([
    ['still there for the same user', '7', true],
    ['gone for another user', '8', false],
  ])(
    'after an expired session and a restart, the likes in the history are %s',
    async (_name, id, isBookmarked) => {
      const { store } = await launchLoggedIn();
      store.dispatch({
        type: 'LOADED',
        payload: {
          entities: {
            novels: { 1: { id: 1, user: 2, is_bookmarked: true } },
            users: { 2: { id: 2, is_followed: true } },
          },
        },
      });
      store.dispatch(addBrowsingHistoryNovels(1));
      store.dispatch(logout());
      await tick(5000);
      kill();

      const next = await launch();
      expect(next.store.getState().auth.user).toBeNull();
      next.store.dispatch({
        ...login,
        payload: { ...login.payload, user: { ...login.payload.user, id } },
      });
      const { entities, browsingHistoryNovels } = next.store.getState();
      expect(browsingHistoryNovels.items).toEqual([1]);
      expect(entities.novels[1].is_bookmarked).toBe(isBookmarked);
      expect(entities.users[2].is_followed).toBe(isBookmarked);
    },
  );

  test('a broken file without another copy is not replaced by a new state', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await launchLoggedIn();
    kill();
    const broken = files.get(ROOT).slice(0, -10);
    files.set(ROOT, broken);

    const app = await launch();
    expect(alert.mock.calls).toEqual([
      [en.savedStateLoadError, en.savedStateLoadErrorInfo, expect.any(Array)],
    ]);
    app.store.dispatch(addSearchHistory('not kept'));
    await tick(5000);
    expect(files.get(ROOT)).toBe(broken);
  });

  test('going to the background repeats a save that failed', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const { store } = await launchLoggedIn();
    failWrites = true;
    store.dispatch(addSearchHistory('second'));
    await tick(5000);
    failWrites = false;
    emitAppState('background');
    await tick(5000);
    expect(savedSlice('searchHistory').items).toEqual(['second', 'first']);
  });

  test('a full disk leaves the saved state alone, and the next save repairs it', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { store } = await launchLoggedIn();
    const before = files.get(ROOT);
    failWrites = true;
    store.dispatch(addSearchHistory('second'));
    await tick(5000);
    expect(files.get(ROOT)).toBe(before);
    expect(error).toHaveBeenCalledWith(
      'Error storing data',
      expect.objectContaining({ message: 'ENOSPC' }),
    );

    failWrites = false;
    store.dispatch(addSearchHistory('third'));
    await tick(5000);
    expect(savedSlice('searchHistory').items).toEqual([
      'third',
      'second',
      'first',
    ]);
  });
});

describe('safe file storage', () => {
  const create = () =>
    createSafeFileStorage(FileSystemStorage, RNFetchBlob.fs);
  const settle = async (promise) => {
    const result = promise.then(
      () => 'written',
      (err) => err.message,
    );
    await tick(5000);
    return result;
  };

  test('keeps one write in flight and settles every caller by the write that covers its value', async () => {
    const storage = create();
    const results = ['1', '2', '3', '4'].map((value) =>
      storage.setItem('record', value),
    );
    await tick(WRITE_MS / 2);
    results.push(storage.setItem('record', '5'), storage.setItem('record', '6'));
    await tick(5000);
    await Promise.all(results);

    expect(maxRunning).toBe(1);
    expect(writes.map(({ text }) => text)).toEqual(['4', '6']);
    expect(files.get('/persistStore/record')).toBe('6');
  });

  test('a record is on disk when its write resolves, and can be read back', async () => {
    const storage = create();
    storage.setItem('record', '["a"]');
    const write = storage.setItem('record', '["b"]');
    const read = storage.getItem('record');
    await tick(WRITE_MS);
    await write;
    expect(files.get('/persistStore/record')).toBe('["b"]');
    expect(await read).toBe('["b"]');
  });

  test('a failed write rejects for every waiting caller and is not skipped afterwards', async () => {
    const storage = create();
    expect(await settle(storage.setItem('record', '"kept"'))).toBe('written');
    failWrites = true;
    const first = settle(storage.setItem('record', '"a"'));
    const second = settle(storage.setItem('record', '"b"'));
    expect([await first, await second]).toEqual(['ENOSPC', 'ENOSPC']);
    expect(files.get('/persistStore/record')).toBe('"kept"');
    const read = storage.getItem('record');
    await tick(0);
    expect(await read).toBe('"kept"');

    failWrites = false;
    expect(await settle(storage.setItem('record', '"b"'))).toBe('written');
    expect(files.get('/persistStore/record')).toBe('"b"');
  });

  test('a failed move rejects, but its value is not lost', async () => {
    const storage = create();
    await settle(storage.setItem('record', '"old"'));
    RNFetchBlob.fs.mv = async (path, dest) => {
      files.delete(dest);
      throw new Error('mv failed for unknown reasons');
    };
    expect(await settle(storage.setItem('record', '"new"'))).toBe(
      'mv failed for unknown reasons',
    );
    // The temporary file is the only copy now, so it is not written over.
    expect(await settle(storage.setItem('record', '"newer"'))).toBe(
      'mv failed for unknown reasons',
    );
    expect(files.get('/persistStore/record.tmp')).toBe('"new"');
    const read = storage.getItem('record');
    await tick(0);
    expect(await read).toBe('"new"');
  });

  test.each([
    ['the file', '"newer"', 'record'],
    ['the temporary file next to a broken one', '"cut o', 'record.tmp'],
  ])(
    'a value that cannot be read is not taken for a missing one: %s',
    async (_name, text, unreadable) => {
      files.set('/persistStore/record', text);
      files.set('/persistStore/record.tmp', '"older"');
      const before = Array.from(files.entries());
      const makeReadable = failReads(`/persistStore/${unreadable}`);
      const storage = create();
      expect(await settle(storage.getItem('record'))).toBe('EMFILE');
      expect(await settle(storage.setItem('record', '"b"'))).toBe('EMFILE');
      expect(writes).toEqual([]);
      expect(moves).toEqual([]);
      expect(Array.from(files.entries())).toEqual(before);

      makeReadable();
      expect(await settle(storage.setItem('record', '"b"'))).toBe('written');
      expect(files.get('/persistStore/record')).toBe('"b"');
    },
  );

  test('a removed key does not come back from a temporary file and can be written again', async () => {
    files.set('/persistStore/record.tmp', '"left over"');
    const storage = create();
    await settle(storage.setItem('record', '"a"'));
    files.set('/persistStore/record.tmp', '"left over"');
    await settle(storage.removeItem('record'));
    expect(files.size).toBe(0);
    const read = create().getItem('record');
    await tick(0);
    expect(await read).toBeNull();

    await settle(storage.setItem('record', '"a"'));
    expect(files.get('/persistStore/record')).toBe('"a"');
  });

  test('getAllKeys lists a key once and no temporary files', async () => {
    files.set('/persistStore/persist-root', '{}');
    files.set('/persistStore/persist-root.tmp', '{}');
    files.set('/persistStore/moved.tmp', '"only copy"');
    files.set('/persistStore/partial.tmp', '"cut o');
    const keys = create().getAllKeys();
    await tick(0);
    expect((await keys).sort()).toEqual(['moved', 'persist:root']);
  });

  test('writes the file directly on iOS, where that is atomic and a move cannot replace a file', async () => {
    Platform.OS = 'ios';
    const storage = create();
    await settle(storage.setItem('record', '"a"'));
    await settle(storage.setItem('record', '"b"'));
    expect(moves).toEqual([]);
    expect(Array.from(files.entries())).toEqual([
      ['/persistStore/record', '"b"'],
    ]);
  });
});

describe('app state file on iOS', () => {
  test('a file that cannot be read, which the library reports as empty, is not saved over', async () => {
    Platform.OS = 'ios';
    RNFetchBlob.fs.stat = async (path) => ({ size: files.get(path).length });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    // Left by an app that was killed during its very first save.
    files.set(ROOT, '');
    await launchLoggedIn();
    expect(alert).not.toHaveBeenCalled();
    expect(savedSlice('searchHistory').items).toEqual(['first']);
    kill();

    const before = files.get(ROOT);
    const read = RNFetchBlob.fs.readFile;
    RNFetchBlob.fs.readFile = async () => '';
    const app = await launch();
    expect(alert).toHaveBeenCalledTimes(1);
    app.store.dispatch(addSearchHistory('not kept'));
    await tick(5000);
    expect(files.get(ROOT)).toBe(before);
    kill();

    RNFetchBlob.fs.readFile = read;
    expect(history(await launch())).toEqual(['first']);
  });
});

// Damaged for good: what is stored there now can never be read again.
const breakFile = (path) => {
  const broken = files.get(path);
  const read = RNFetchBlob.fs.readFile;
  RNFetchBlob.fs.readFile = async (target, ...args) => {
    if (target !== path || files.get(target) !== broken) {
      return read(target, ...args);
    }
    if (Platform.OS === 'ios') {
      return '';
    }
    throw new Error('EIO');
  };
};

const oldSearch = (item) => JSON.stringify({ items: [item] });

describe('PX-3458 legacy history receipt safety', () => {
  const receiptPath = '/persistStore/pxviewLegacyMigrationBaseline';
  const pendingPath = '/persistStore/pxviewLegacyMigrationPending';
  const quarantinePath = '/persistStore/pxviewLegacyV4HistoryQuarantine';
  const slice = 'browsingHistoryIllusts';
  const historyKey = `reduxPersist:${slice}`;
  const receipt = JSON.stringify({ _v4HistoryWritten: { [slice]: ['202'] } });

  const fixture = () => {
    const entities = {
      users: { 1: { id: 1, name: 'U1' } },
      illusts: {
        101: { id: 101, user: 1, title: 'I101' },
        202: { id: 202, user: 1, title: 'I202' },
        303: { id: 303, user: 1, title: 'I303' },
      },
      novels: {},
    };
    const history = JSON.stringify({ items: [101, 202, 303] });
    const raw = new Map([
      ['reduxPersist:entities', JSON.stringify(entities)],
      [historyKey, history],
    ]);
    files.set(ROOT, JSON.stringify({
      entities: JSON.stringify(entities),
      [slice]: JSON.stringify({ items: [] }),
      _persist: JSON.stringify({ version: 1, rehydrated: true }),
    }));
    files.set(receiptPath, receipt);
    files.set(pendingPath, JSON.stringify(['reduxPersist:entities']));
    files.set(quarantinePath, JSON.stringify([`${slice}:101`]));
    return {
      raw,
      history,
      legacyStorage: {
        getItem: jest.fn(async (key) => raw.get(key) ?? null),
        getAllKeys: jest.fn(async () => Array.from(raw.keys())),
        removeMany: jest.fn(async (keys) => keys.forEach((key) => raw.delete(key))),
      },
    };
  };

  test.each(['read failure', 'invalid JSON', 'empty text', 'invalid ID list'])(
    '%s preserves the cleared root and raw history, then retries',
    async (fault) => {
      const { raw, history: rawHistory, legacyStorage } = fixture();
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      let restore = () => {};
      if (fault === 'read failure') restore = failReads(receiptPath);
      else files.set(receiptPath, {
        'invalid JSON': '{broken',
        'empty text': '',
        'invalid ID list': '{"_v4HistoryWritten":{"browsingHistoryIllusts":false}}',
      }[fault]);
      const before = Array.from(files.entries());
      const oldLegacy = Array.from(raw.entries());
      const app = await launch({ legacyStorage });
      expect(app.store.getState()[slice].items).toEqual([]);
      expect(alert).toHaveBeenLastCalledWith(
        en.savedStateLoadError, en.savedStateLoadErrorInfo, [{ text: en.ok }],
      );
      app.store.dispatch(addSearchHistory('not saved'));
      await tick(5000);
      expect(writes).toEqual([]);
      expect(moves).toEqual([]);
      expect(Array.from(files.entries())).toEqual(before);
      expect(legacyStorage.getItem).not.toHaveBeenCalled();
      expect(legacyStorage.removeMany).not.toHaveBeenCalled();
      expect(Array.from(raw.entries())).toEqual(oldLegacy);

      kill();
      restore();
      files.set(receiptPath, receipt);
      const healthy = await launch({ legacyStorage });
      expect(healthy.store.getState()[slice].items).toEqual([303]);
      expect(raw.get(historyKey)).toBe(rawHistory);
      expect(savedSlice(slice).items).toEqual([303]);
    },
  );

  test.each([false, true])(
    'a receipt that settles after the 60-second deadline cannot reopen writes (failure=%s)',
    async (failLate) => {
      const { raw, legacyStorage } = fixture();
      const before = Array.from(files.entries());
      const oldLegacy = Array.from(raw.entries());
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      const read = RNFetchBlob.fs.readFile;
      let resume;
      const wait = new Promise((resolve) => { resume = resolve; });
      RNFetchBlob.fs.readFile = async (path, ...args) => {
        if (path === receiptPath) {
          await wait;
          if (failLate) throw new Error('EIO');
        }
        return read(path, ...args);
      };
      const app = configureStore({ runSagas: false, legacyStorage });
      await tick(59999);
      expect(alert).not.toHaveBeenCalled();
      await tick(2);
      await app.persistor.legacyCleanupPromise;
      expect(alert).toHaveBeenLastCalledWith(
        en.savedStateLoadError, en.savedStateLoadErrorInfo, expect.any(Array),
      );
      // The existing root-load reset option is still available; a stale
      // confirmation must become harmless if the late result is ambiguous.
      const reset = alert.mock.calls.at(-1)[2].find(({ text }) => text === en.savedStateReset);
      expect(reset).toBeDefined();
      if (failLate) reset.onPress();
      const confirmation = failLate
        ? alert.mock.calls.at(-1)[2].find(({ text }) => text === en.savedStateReset)
        : null;
      resume();
      await tick(5000);
      if (confirmation) confirmation.onPress();
      app.store.dispatch(addSearchHistory('after timeout'));
      await tick(5000);
      expect(writes).toEqual([]);
      expect(moves).toEqual([]);
      expect(Array.from(files.entries())).toEqual(before);
      expect(legacyStorage.removeMany).not.toHaveBeenCalled();
      expect(Array.from(raw.entries())).toEqual(oldLegacy);
      if (failLate) {
        expect(alert).toHaveBeenLastCalledWith(
          en.savedStateLoadError, en.savedStateLoadErrorInfo, [{ text: en.ok }],
        );
      }
    },
  );

  test.each([false, true])(
    'user clears are held until the first imported root has a durable receipt (failure=%s)',
    async (failLate) => {
      const { raw, history: rawHistory, legacyStorage } = fixture();
      const read = RNFetchBlob.fs.readFile;
      let reads = 0;
      let armed = false;
      let resume;
      const wait = new Promise((resolve) => { resume = resolve; });
      RNFetchBlob.fs.readFile = async (path, ...args) => {
        if (path === receiptPath && ++reads > 1) {
          armed = true;
          await wait;
          if (failLate) throw new Error('EIO');
        }
        return read(path, ...args);
      };
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      const app = configureStore({ runSagas: false, legacyStorage });
      for (let i = 0; i < 100 && !armed; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await tick(10);
      }
      expect(armed).toBe(true);
      expect(app.persistor.getState().bootstrapped).toBe(true);
      expect(savedSlice(slice).items).toEqual([303]);
      const imported = files.get(ROOT);
      const writesBefore = writes.length;

      app.store.dispatch(clearBrowsingHistoryIllusts());
      expect(app.store.getState()[slice].items).toEqual([]);
      // Far beyond the normal one-second persistence coalescing window.
      await tick(2000);
      expect(files.get(ROOT)).toBe(imported);
      expect(writes).toHaveLength(writesBefore);
      expect(raw.get(historyKey)).toBe(rawHistory);
      expect(legacyStorage.removeMany).not.toHaveBeenCalled();

      resume();
      await tick(5000);
      await app.persistor.legacyCleanupPromise;
      if (failLate) {
        expect(files.get(ROOT)).toBe(imported);
        expect(files.get(receiptPath)).toBe(receipt);
        expect(alert).toHaveBeenLastCalledWith(
          en.savedStateLoadError, en.savedStateLoadErrorInfo, [{ text: en.ok }],
        );
        expect(legacyStorage.removeMany).not.toHaveBeenCalled();
      } else {
        expect(savedSlice(slice).items).toEqual([]);
        expect(JSON.parse(files.get(receiptPath))._v4HistoryWritten[slice]).toContain('303');
        expect(alert).not.toHaveBeenCalled();
      }
      expect(raw.get(historyKey)).toBe(rawHistory);

      kill();
      RNFetchBlob.fs.readFile = read;
      const next = await launch({ legacyStorage });
      // A failed commit never promised to save the clear; a successful one did.
      expect(next.store.getState()[slice].items).toEqual(failLate ? [303] : []);
    },
  );

  test('a failed initial receipt write leaves the imported history read-only', async () => {
    const { raw, history: rawHistory, legacyStorage } = fixture();
    files.delete(ROOT);
    files.delete(receiptPath);
    const write = RNFetchBlob.fs.writeFile;
    RNFetchBlob.fs.writeFile = async (path, ...args) => {
      if (path === receiptPath || path === `${receiptPath}.tmp`) {
        throw new Error('EIO');
      }
      return write(path, ...args);
    };
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const app = await launch({ legacyStorage });
    expect(app.store.getState()[slice].items).toEqual([202, 303]);
    expect(alert).toHaveBeenLastCalledWith(
      en.savedStateLoadError, en.savedStateLoadErrorInfo, [{ text: en.ok }],
    );
    app.store.dispatch(clearBrowsingHistoryIllusts());
    await tick(5000);
    expect(files.has(ROOT)).toBe(false);
    expect(raw.get(historyKey)).toBe(rawHistory);
    expect(legacyStorage.removeMany).not.toHaveBeenCalled();

    kill();
    RNFetchBlob.fs.writeFile = write;
    expect((await launch({ legacyStorage })).store.getState()[slice].items).toEqual([202, 303]);
  });

  test.each(['quarantine', 'pending'])(
    'F1: skipped baseline after a failed %s write keeps retained history read-only',
    async (failedRecord) => {
      const entities = {
        users: { 2: { id: 2, name: 'U2' } },
        illusts: { 202: { id: 202, user: 2, title: 'I202' } },
        novels: {},
      };
      const history = JSON.stringify({ items: [101, 202] });
      const raw = new Map([
        ['persist:root', JSON.stringify({
          entities: JSON.stringify(entities),
          _persist: JSON.stringify({ version: 1, rehydrated: true }),
        })],
        ['reduxPersist:entities', '{corrupt'],
        [historyKey, history],
      ]);
      const legacyStorage = {
        getItem: async (key) => raw.get(key) ?? null,
        getAllKeys: async () => Array.from(raw.keys()),
        removeMany: jest.fn(async (keys) => keys.forEach((key) => raw.delete(key))),
      };
      // The pending prefix requires scanning the corrupt entities and history.
      // Resolving it to concrete keys also forces a pending-record write.
      files.set(pendingPath, JSON.stringify(['reduxPersist:']));
      const failedPath = failedRecord === 'quarantine' ? quarantinePath : pendingPath;
      const write = RNFetchBlob.fs.writeFile;
      RNFetchBlob.fs.writeFile = async (path, ...args) => {
        if (path === failedPath || path === `${failedPath}.tmp`) throw new Error('EIO');
        return write(path, ...args);
      };
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      const first = await launch({ legacyStorage });
      expect(first.store.getState()[slice].items).toEqual([202]);
      expect(alert).toHaveBeenLastCalledWith(
        en.savedStateLoadError, en.savedStateLoadErrorInfo, [{ text: en.ok }],
      );
      first.store.dispatch(clearBrowsingHistoryIllusts());
      await tick(5000);
      expect(files.has(ROOT)).toBe(false);
      expect(raw.get(historyKey)).toBe(history);
      expect(legacyStorage.removeMany).not.toHaveBeenCalled();

      kill();
      RNFetchBlob.fs.writeFile = write;
      const second = await launch({ legacyStorage });
      expect(second.store.getState()[slice].items).toEqual([202]);
      expect(JSON.parse(files.get(receiptPath))._v4HistoryWritten[slice]).toContain('202');
      second.store.dispatch(clearBrowsingHistoryIllusts());
      await tick(5000);
      expect(savedSlice(slice).items).toEqual([]);
      kill();
      expect((await launch({ legacyStorage })).store.getState()[slice].items).toEqual([]);
      expect(raw.get(historyKey)).toBe(history);
    },
  );

  test('F2A: healthy retained history with an orphan does not block saves', async () => {
    const { raw, history: rawHistory, legacyStorage } = fixture();
    const legacyEntities = JSON.parse(raw.get('reduxPersist:entities'));
    delete legacyEntities.illusts[303];
    raw.set('reduxPersist:entities', JSON.stringify(legacyEntities));
    const root = JSON.parse(files.get(ROOT));
    root.entities = JSON.stringify(legacyEntities);
    files.set(ROOT, JSON.stringify(root));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

    const first = await launch({ legacyStorage });
    expect(first.store.getState()[slice].items).toEqual([]);
    expect(alert).not.toHaveBeenCalled();
    first.store.dispatch(addSearchHistory('user-edit-should-save'));
    await tick(5000);
    expect(savedSlice('searchHistory').items).toEqual(['user-edit-should-save']);
    expect(raw.get(historyKey)).toBe(rawHistory);
    expect(JSON.parse(files.get(quarantinePath))).toContain(`${slice}:303`);

    kill();
    // A later cache fill is not proof that the cold-backup ID was a new visit.
    const warmed = JSON.parse(files.get(ROOT));
    warmed.entities = JSON.stringify({
      users: { 1: { id: 1, name: 'U1' } },
      illusts: { 303: { id: 303, user: 1, title: 'I303' } },
      novels: {},
    });
    files.set(ROOT, JSON.stringify(warmed));
    expect((await launch({ legacyStorage })).store.getState()[slice].items).toEqual([]);
    expect(alert).not.toHaveBeenCalled();
  });

  test.each([false, true])(
    'F2B: deferred unresolved v5 muteUsers do not lock unrelated saves (mixed=%s)',
    async (mixed) => {
      const oldMuteUsers = mixed ? [{ id: 1000, name: 'U1000' }, 999] : [999];
      const oldRoot = JSON.stringify({
        muteUsers: JSON.stringify({ items: oldMuteUsers }),
        searchHistory: oldSearch('from-v5'),
        _persist: JSON.stringify({ version: 1, rehydrated: true }),
      });
      const raw = new Map([
        ['persist:root', oldRoot],
        ['reduxPersist:entities', JSON.stringify({
          users: { 999: { id: 999, name: 'U999' } }, illusts: {}, novels: {},
        })],
      ]);
      let failEntities = true;
      const legacyStorage = {
        getItem: async (key) => {
          if (key === 'reduxPersist:entities' && failEntities) throw new Error('EIO');
          return raw.get(key) ?? null;
        },
        getAllKeys: async () => Array.from(raw.keys()),
        removeMany: async (keys) => keys.forEach((key) => raw.delete(key)),
      };
      files.set(ROOT, JSON.stringify({
        entities: JSON.stringify({ users: {}, illusts: {}, novels: {} }),
        muteUsers: JSON.stringify({ items: [] }),
        searchHistory: JSON.stringify({ items: [] }),
        _persist: JSON.stringify({ version: 1, rehydrated: true }),
      }));
      files.set(receiptPath, '{}');
      files.set(pendingPath, JSON.stringify(['persist:root', 'reduxPersist:entities']));
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      const first = await launch({ legacyStorage });
      expect(alert).not.toHaveBeenCalled();
      expect(first.store.getState().muteUsers.items).toEqual([]);
      expect(history(first)).toEqual(['from-v5']);
      expect(JSON.parse(files.get(receiptPath))._v5Written).toContain('searchHistory');
      expect(JSON.parse(files.get(receiptPath))._v5Written).not.toContain('muteUsers');
      first.store.dispatch(clearSearchHistory());
      first.store.dispatch(addSearchHistory('new-search'));
      await tick(5000);
      expect(savedSlice('searchHistory').items).toEqual(['new-search']);
      expect(raw.get('persist:root')).toBe(oldRoot);

      kill();
      failEntities = false;
      const second = await launch({ legacyStorage });
      expect(history(second)).toEqual(['new-search']);
      expect(second.store.getState().muteUsers.items.map((item) => item.id)).toEqual(
        mixed ? [1000, 999] : [999],
      );
      expect(alert).not.toHaveBeenCalled();
    },
  );

  test.each([
    ['cached missing id, pending', { name: 'invalid' }, { id: 999 }, true, false],
    ['cached mismatched id, pending', { id: 888 }, { id: 999 }, true, false],
    ['cached missing id, readable', { name: 'invalid' }, { id: 999 }, false, false],
    ['cached mismatched id, readable', { id: 888 }, { id: 999 }, false, false],
    ['legacy missing id', null, { name: 'invalid' }, false, false],
    ['legacy mismatched id', null, { id: 888 }, false, false],
    ['matching numeric cache id', { id: 999 }, { id: 999 }, true, true],
    ['matching string cache id', { id: '999' }, { id: 999 }, false, true],
  ])(
    'F2B: primitive v5 mute ID must match its resolved user (%s)',
    async (_name, cachedUser, legacyUser, initiallyPending, valid) => {
      const oldRoot = JSON.stringify({
        muteUsers: JSON.stringify({ items: [999] }),
        searchHistory: oldSearch('from-v5'),
        _persist: JSON.stringify({ version: 1, rehydrated: true }),
      });
      const entityKey = 'reduxPersist:entities';
      const oldEntities = JSON.stringify({
        users: { 999: legacyUser }, illusts: {}, novels: {},
      });
      const raw = new Map([['persist:root', oldRoot], [entityKey, oldEntities]]);
      let failEntities = initiallyPending;
      const legacyStorage = {
        getItem: async (key) => {
          if (key === entityKey && failEntities) throw new Error('EIO');
          return raw.get(key) ?? null;
        },
        getAllKeys: async () => Array.from(raw.keys()),
        removeMany: async (keys) => keys.forEach((key) => raw.delete(key)),
      };
      files.set(ROOT, JSON.stringify({
        entities: JSON.stringify({
          users: cachedUser ? { 999: cachedUser } : {}, illusts: {}, novels: {},
        }),
        muteUsers: JSON.stringify({ items: [] }),
        searchHistory: JSON.stringify({ items: [] }),
        _persist: JSON.stringify({ version: 1, rehydrated: true }),
      }));
      files.set(receiptPath, '{}');
      files.set(pendingPath, JSON.stringify(['persist:root', entityKey]));
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

      const first = await launch({ legacyStorage });
      const expected = valid ? ['999'] : [];
      expect(first.store.getState().muteUsers.items.map((item) => String(item.id))).toEqual(expected);
      expect(savedSlice('muteUsers').items.map((item) => String(item.id))).toEqual(expected);
      expect(alert).not.toHaveBeenCalled();
      expect(history(first)).toEqual(['from-v5']);
      if (!valid) {
        expect(raw.get('persist:root')).toBe(oldRoot);
        expect(raw.get(entityKey)).toBe(oldEntities);
        expect(JSON.parse(files.get(receiptPath))._v5Written).not.toContain('muteUsers');
      }
      first.store.dispatch(clearSearchHistory());
      first.store.dispatch(addSearchHistory('new-search'));
      await tick(5000);
      expect(savedSlice('searchHistory').items).toEqual(['new-search']);

      kill();
      failEntities = false;
      if (!valid) {
        // Models the old entity source becoming healthy; no wrong mute ID
        // may have been saved or receipted before this point.
        raw.set(entityKey, JSON.stringify({
          users: { 999: { id: 999, name: 'U999' } }, illusts: {}, novels: {},
        }));
      }
      const next = await launch({ legacyStorage });
      expect(next.store.getState().muteUsers.items.map((item) => String(item.id))).toEqual(['999']);
      expect(savedSlice('muteUsers').items.map((item) => String(item.id))).toEqual(['999']);
      expect(history(next)).toEqual(['new-search']);
      expect(alert).not.toHaveBeenCalled();
    },
  );

  test.each([false, true])(
    'F2B: a previously confirmed raw entity is retried, not deleted, when needed (prefix=%s)',
    async (prefixConfirmed) => {
      const entityKey = 'reduxPersist:entities';
      const unrelatedKey = 'reduxPersist:searchHistory';
      const oldRoot = JSON.stringify({
        muteUsers: JSON.stringify({ items: [999] }),
        searchHistory: oldSearch('from-v5'),
        _persist: JSON.stringify({ version: 1, rehydrated: true }),
      });
      const oldEntities = JSON.stringify({
        users: { 999: { id: 999, name: 'U999' } }, illusts: {}, novels: {},
      });
      const raw = new Map([
        ['persist:root', oldRoot],
        [entityKey, oldEntities],
        [unrelatedKey, oldSearch('already-confirmed-do-not-replay')],
      ]);
      const legacyStorage = {
        getItem: jest.fn(async (key) => raw.get(key) ?? null),
        getAllKeys: async () => Array.from(raw.keys()),
        removeMany: async (keys) => keys.forEach((key) => raw.delete(key)),
      };
      files.set(ROOT, JSON.stringify({
        entities: JSON.stringify({
          users: { 999: { id: 888, name: 'stale cache' } }, illusts: {}, novels: {},
        }),
        muteUsers: JSON.stringify({ items: [] }),
        searchHistory: JSON.stringify({ items: [] }),
        _persist: JSON.stringify({ version: 1, rehydrated: true }),
      }));
      files.set(receiptPath, '{}');
      files.set(pendingPath, JSON.stringify(['persist:root']));
      files.set('/persistStore/pxviewLegacyMigrationConfirmed', JSON.stringify(
        prefixConfirmed ? ['reduxPersist:'] : [entityKey, unrelatedKey],
      ));
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

      const first = await launch({ legacyStorage });
      expect(first.store.getState().muteUsers.items).toEqual([]);
      expect(history(first)).toEqual(['from-v5']);
      expect(raw.get(entityKey)).toBe(oldEntities);
      expect(raw.get('persist:root')).toBe(oldRoot);
      expect(JSON.parse(files.get(pendingPath))).toContain(entityKey);
      expect(legacyStorage.getItem).not.toHaveBeenCalledWith(entityKey);
      expect(legacyStorage.getItem).not.toHaveBeenCalledWith(unrelatedKey);
      first.store.dispatch(clearSearchHistory());
      first.store.dispatch(addSearchHistory('new-search'));
      await tick(5000);
      expect(savedSlice('searchHistory').items).toEqual(['new-search']);
      expect(alert).not.toHaveBeenCalled();

      kill();
      const next = await launch({ legacyStorage });
      expect(legacyStorage.getItem).toHaveBeenCalledWith(entityKey);
      expect(legacyStorage.getItem).not.toHaveBeenCalledWith(unrelatedKey);
      expect(next.store.getState().muteUsers.items.map((item) => String(item.id))).toEqual(['999']);
      expect(savedSlice('muteUsers').items.map((item) => String(item.id))).toEqual(['999']);
      expect(history(next)).toEqual(['new-search']);
      expect(alert).not.toHaveBeenCalled();
    },
  );

  test('the scalar-only missing-baseline fallback still preserves a local setting edit', async () => {
    const raw = new Map([
      ['reduxPersist:highlightTags', JSON.stringify({ items: ['seed'] })],
      ['reduxPersist:novelSettings', JSON.stringify({ fontSize: 18, lineHeight: 1.5 })],
    ]);
    let failScalarRead = true;
    const legacyStorage = {
      getItem: async (key) => {
        if (key === 'reduxPersist:novelSettings' && failScalarRead) throw new Error('EIO');
        return raw.get(key) ?? null;
      },
      getAllKeys: async () => Array.from(raw.keys()),
      removeMany: async (keys) => keys.forEach((key) => raw.delete(key)),
    };
    const write = RNFetchBlob.fs.writeFile;
    RNFetchBlob.fs.writeFile = async (path, ...args) => {
      if (path === receiptPath || path === `${receiptPath}.tmp`) throw new Error('EIO');
      return write(path, ...args);
    };
    const app = await launch({ legacyStorage });
    app.store.dispatch(setNovelSettings({ fontSize: 20, lineHeight: 1.2 }));
    await tick(5000);
    expect(savedSlice('novelSettings')).toEqual({ fontSize: 20, lineHeight: 1.2 });

    kill();
    RNFetchBlob.fs.writeFile = write;
    failScalarRead = false;
    const next = await launch({ legacyStorage });
    expect(next.store.getState().novelSettings).toEqual({ fontSize: 20, lineHeight: 1.2 });
    expect(raw.has('reduxPersist:novelSettings')).toBe(true);
  });

  test('a failed receipt update stops later user edits and legacy cleanup', async () => {
    const { raw, history: rawHistory, legacyStorage } = fixture();
    const read = RNFetchBlob.fs.readFile;
    let receiptReads = 0;
    RNFetchBlob.fs.readFile = async (path, ...args) => {
      if (path === receiptPath && ++receiptReads > 1) throw new Error('EIO');
      return read(path, ...args);
    };
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const app = await launch({ legacyStorage });
    expect(app.store.getState()[slice].items).toEqual([303]);
    expect(alert).toHaveBeenLastCalledWith(
      en.savedStateLoadError, en.savedStateLoadErrorInfo, [{ text: en.ok }],
    );
    expect(raw.get(historyKey)).toBe(rawHistory);
    expect(legacyStorage.removeMany).not.toHaveBeenCalled();
    const persisted = files.get(ROOT);
    app.store.dispatch(addSearchHistory('not saved'));
    await tick(5000);
    expect(files.get(ROOT)).toBe(persisted);
  });
});

describe('reset of a state that can never be read again', () => {
  let alert;

  const titles = () => alert.mock.calls.map(([title]) => title);
  const lastButtons = () => alert.mock.calls.at(-1)[2];
  const press = (text) =>
    lastButtons()
      .find((button) => button.text === text)
      .onPress?.();

  // A launch that cannot read the state and shows the notice.
  const launchBroken = async () => {
    await launchLoggedIn();
    kill();
    breakFile(ROOT);
    if (Platform.OS === 'android') {
      files.set(ROOT_TEMP, JSON.stringify({ searchHistory: oldSearch('x') }));
    }
    writes = [];
    return launch();
  };

  beforeEach(() => {
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });

  test.each(['android', 'ios'])(
    'on %s, this session is saved from then on, and the next start has it',
    async (os) => {
      Platform.OS = os;
      RNFetchBlob.fs.stat = async (path) => ({ size: files.get(path).length });
      const { store } = await launchBroken();
      store.dispatch({
        ...login,
        payload: { ...login.payload, user: { ...login.payload.user, id: '8' } },
      });
      const state = store.getState();

      press(en.savedStateReset);
      expect(alert).toHaveBeenLastCalledWith(
        en.savedStateReset,
        en.savedStateResetConfirm,
        expect.any(Array),
      );
      await tick(5000);
      expect(writes).toEqual([]);
      press(en.savedStateReset);
      // No other change is needed, and the state stays as it is.
      await tick(500);
      expect(savedSlice('auth').user.id).toBe('8');
      expect(savedSlice('searchHistory').items).toEqual([]);
      expect(store.getState()).toEqual(state);
      expect(Array.from(files.keys())).toEqual([ROOT]);

      // redux-persist gives up on a load after a minute.
      await tick(70000);
      store.dispatch(addSearchHistory('new'));
      await tick(5000);
      kill();

      const next = await launch();
      expect(next.store.getState().auth.user.id).toBe('8');
      expect(history(next)).toEqual(['new']);
      expect(titles()).toEqual([en.savedStateLoadError, en.savedStateReset]);
    },
  );

  test('nothing changes without a confirmation', async () => {
    const { store } = await launchBroken();
    const before = Array.from(files.entries());
    press(en.ok);
    press(en.savedStateReset);
    press(en.cancel);
    store.dispatch(addSearchHistory('not kept'));
    await tick(5000);
    expect(writes).toEqual([]);
    expect(Array.from(files.entries())).toEqual(before);
  });

  test('a double tap does not confirm it, and a second confirmation does nothing', async () => {
    const { store } = await launchBroken();
    const place = () =>
      lastButtons().findIndex(({ text }) => text === en.savedStateReset);
    const firstPlace = place();
    press(en.savedStateReset);
    expect(place()).not.toBe(firstPlace);

    press(en.savedStateReset);
    press(en.savedStateReset);
    await tick(500);
    press(en.savedStateReset);
    await tick(500);
    expect(savedSlice('searchHistory').items).toEqual([]);
    expect(writes).toHaveLength(1);
    store.dispatch(addSearchHistory('new'));
    await tick(5000);
    expect(savedSlice('searchHistory').items).toEqual(['new']);
  });

  test('a timed-out load cannot mutate receipts or reset until it settles', async () => {
    await launchLoggedIn();
    kill();
    const pending = '/persistStore/pxviewLegacyMigrationPending';
    const quarantine = 'pxviewLegacyV4HistoryQuarantine';
    const token = 'browsingHistoryIllusts:42';
    files.set(pending, JSON.stringify([`${quarantine}/${token}`]));
    const before = Array.from(files.entries());
    const legacy = {
      getItem: async () => null,
      getAllKeys: async () => ['persist:root'],
      removeMany: jest.fn(),
    };
    const read = RNFetchBlob.fs.readFile;
    let resume;
    const wait = new Promise((resolve) => { resume = resolve; });
    RNFetchBlob.fs.readFile = async (path, ...args) => {
      if (path === ROOT) await wait;
      return read(path, ...args);
    };
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const unlink = jest.spyOn(RNFetchBlob.fs, 'unlink');
    writes = [];
    moves = [];

    await launch({ legacyStorage: legacy });
    press(en.savedStateReset);
    press(en.savedStateReset);
    await tick(1);
    expect(alert).toHaveBeenLastCalledWith(
      en.savedStateReset,
      en.savedStateResetError,
    );
    expect(legacy.removeMany).not.toHaveBeenCalled();

    resume();
    await tick(5000);
    expect(writes).toEqual([]);
    expect(moves).toEqual([]);
    expect(unlink).not.toHaveBeenCalled();
    expect(Array.from(files.entries())).toEqual(before);
    // The next start can be as slow, so this one offers the reset again.
    expect(alert).toHaveBeenLastCalledWith(
      en.savedStateLoadError,
      en.savedStateLoadErrorInfo,
      expect.any(Array),
    );
    kill();

    const next = await launch();
    expect(history(next)).toEqual(['first']);
    expect(JSON.parse(files.get(`/persistStore/${quarantine}`))).toEqual([
      token,
    ]);
  });

  test('data of an older version does not come back', async () => {
    const legacy = new Map([
      [
        'persist:root',
        JSON.stringify({
          auth: JSON.stringify({ user: { id: '5' } }),
          searchHistory: oldSearch('v5'),
        }),
      ],
      ['reduxPersist:searchHistory', oldSearch('v4')],
      ['another key', 'kept'],
      ['persist:root-widget', 'independent v5 store'],
      ['reduxPersist:widget', 'unowned v4 slice'],
    ]);
    const legacyStorage = {
      getAllKeys: async () => Array.from(legacy.keys()),
      getItem: async (key) => legacy.get(key) ?? null,
      removeMany: async (keys) => keys.forEach((key) => legacy.delete(key)),
    };
    // Records of a migration that is not finished.
    const pending = '/persistStore/pxviewLegacyMigrationPending';
    const baseline = '/persistStore/pxviewLegacyMigrationBaseline';
    files.set(pending, '["persist:root","reduxPersist:searchHistory"]');
    files.set(baseline, '{"auth":{"user":null}}');
    const launchWithLegacy = () => launch({ legacyStorage });
    files.set(ROOT, '{}');
    breakFile(ROOT);

    await launchWithLegacy();
    press(en.savedStateReset);
    press(en.savedStateReset);
    await tick(5000);
    expect(Array.from(legacy.keys())).toEqual([
      'another key',
      'persist:root-widget',
      'reduxPersist:widget',
    ]);
    kill();

    const next = await launchWithLegacy();
    expect(next.store.getState().auth.user).toBeNull();
    expect(history(next)).toEqual([]);
    expect(titles()).toEqual([en.savedStateLoadError, en.savedStateReset]);
    await tick(5000);
    expect(Array.from(files.keys())).toEqual([ROOT]);
  });

  test.each([
    [
      'the file cannot be removed',
      () => {
        RNFetchBlob.fs.unlink = async () => {
          throw new Error('EACCES');
        };
      },
    ],
    [
      'the new state cannot be written',
      () => {
        // redux-persist reports it in development.
        jest.spyOn(console, 'error').mockImplementation(() => {});
        failWrites = true;
      },
    ],
  ])('the user is told when it failed: %s', async (_name, arrange) => {
    const { store } = await launchBroken();
    arrange();
    press(en.savedStateReset);
    press(en.savedStateReset);
    AppState.currentState = 'background';
    await tick(5000);
    expect(titles()).toEqual([en.savedStateLoadError, en.savedStateReset]);
    emitAppState('active');
    expect(alert).toHaveBeenLastCalledWith(
      en.savedStateReset,
      en.savedStateResetError,
    );

    // As the message says, nothing is saved until the next start.
    failWrites = false;
    const before = Array.from(files.entries());
    store.dispatch(addSearchHistory('not kept'));
    await tick(5000);
    expect(Array.from(files.entries())).toEqual(before);
  });
});

describe('number and size of the saves', () => {
  const feedPage = (page) => ({
    type: 'FEED_PAGE',
    payload: {
      entities: {
        illusts: { [page]: { id: page, user: page, title: `Illust ${page}` } },
        users: { [page]: { id: page, name: `User ${page}` } },
        illustComments: { [page]: { id: page, comment: 'c'.repeat(100) } },
        novelComments: { [page]: { id: page, comment: 'c'.repeat(100) } },
        userPreviews: { [page]: { id: page, user: page, illusts: [page] } },
        userProfiles: { [page]: { id: page, user: { id: page } } },
        illustTags: { [`tag${page}`]: { tag: `tag${page}`, illust: page } },
      },
    },
  });

  test('a state that is saved already is not written again', async () => {
    const { store } = await launchLoggedIn();
    store.dispatch(feedPage(1));
    await tick(5000);
    writes = [];
    store.dispatch(feedPage(2));
    await tick(5000);
    store.dispatch(feedPage(3));
    await tick(5000);
    expect(writes).toEqual([]);
  });

  test('many changes are saved about once per second, the last one included', async () => {
    const { store } = await launchLoggedIn();
    writes = [];
    for (let i = 0; i < 30; i += 1) {
      store.dispatch(addSearchHistory(`word ${i}`));
      // eslint-disable-next-line no-await-in-loop
      await tick(100);
    }
    await tick(1100);
    expect(writes.length).toBeGreaterThanOrEqual(3);
    expect(writes.length).toBeLessThanOrEqual(5);
    expect(savedSlice('searchHistory').items[0]).toBe('word 29');
  });

  test.each(['background', 'inactive'])(
    'the last changes are saved at once when the app becomes %s',
    async (state) => {
      const { store } = await launchLoggedIn();
      store.dispatch(addSearchHistory('second'));
      await tick(100);
      store.dispatch(addSearchHistory('third'));
      await tick(10);
      emitAppState(state);
      // Only the native write, not the rest of the second.
      await tick(WRITE_MS);
      kill();
      expect(savedSlice('searchHistory').items).toEqual([
        'third',
        'second',
        'first',
      ]);
    },
  );

  test('a change made while the app goes to the background is saved too', async () => {
    const { store } = await launchLoggedIn();
    store.dispatch(addSearchHistory('second'));
    await tick(100);
    // As a screen that was opened later, so its listener comes last.
    const { remove } = AppState.addEventListener('change', () => {
      store.dispatch({
        type: READING_PROGRESS.SET,
        payload: { novelId: 1, page: 2 },
      });
    });
    emitAppState('background');
    await tick(WRITE_MS);
    kill();
    remove();
    const next = await launch();
    expect(next.store.getState().readingProgress).toEqual({ 1: { page: 2 } });
  });

  test('persistor.flush() waits until the change is on disk', async () => {
    const { store, persistor } = await launchLoggedIn();
    store.dispatch(addSearchHistory('second'));
    await tick(WRITE_MS / 2);
    store.dispatch(addSearchHistory('third'));
    let onDisk = null;
    persistor.flush().then(() => {
      onDisk = savedSlice('searchHistory').items;
    });
    await tick(WRITE_MS * 3);
    expect(onDisk).toEqual(['third', 'second', 'first']);
  });

  test('a device clock that was set back does not hold the save back', async () => {
    const { store } = await launchLoggedIn();
    store.dispatch(addSearchHistory('second'));
    await tick(100);
    jest.setSystemTime(Date.now() - 86400000);
    store.dispatch(addSearchHistory('third'));
    await tick(1200);
    expect(savedSlice('searchHistory').items[0]).toBe('third');
  });

  test('a work opened from a list that was saved before is still known after a restart', async () => {
    const { store } = await launchLoggedIn();
    store.dispatch(feedPage(1));
    await tick(5000);
    store.dispatch(addBrowsingHistoryIllusts(1));
    await tick(5000);
    kill();

    const next = await launch();
    const { browsingHistoryIllusts, entities } = next.store.getState();
    expect(browsingHistoryIllusts.items).toEqual([1]);
    expect(entities.illusts[1].title).toBe('Illust 1');
  });

  test('comments, user previews and profiles are not saved, history and its artists are', async () => {
    const { store } = await launchLoggedIn();
    store.dispatch(feedPage(1));
    store.dispatch(addBrowsingHistoryIllusts(1));
    // A request that is never answered, so the like is not certain.
    store.dispatch({ type: BOOKMARK_ILLUST.REQUEST, payload: { illustId: 1 } });
    await tick(5000);
    const size = files.get(ROOT).length;
    for (let page = 2; page < 40; page += 1) {
      store.dispatch(feedPage(page));
    }
    // Something else changes, so the file is written again.
    store.dispatch(addSearchHistory('later'));
    await tick(5000);
    expect(savedSlice('searchHistory').items[0]).toBe('later');
    expect(files.get(ROOT).length - size).toBeLessThan(50);
    kill();

    const { illusts, users, ...others } = savedSlice('entities');
    expect(illusts).toEqual({
      1: { id: 1, user: 1, title: 'Illust 1' },
    });
    expect(users).toEqual({ 1: { id: 1, name: 'User 1' } });
    expect(Object.values(others).filter((x) => Object.keys(x).length)).toEqual(
      [],
    );
    const next = (await launch()).store.getState();
    expect(next.browsingHistoryIllusts.items).toEqual([1]);
    expect(next.entities).toMatchObject({ illusts, users });
    expect(next.entities.illustComments).toEqual({});
    expect(next.entities.userProfiles).toEqual({});
  });

  test('the comments and profiles an older version saved are dropped on start', async () => {
    files.set(
      ROOT,
      JSON.stringify({
        browsingHistoryNovels: JSON.stringify({ items: [5] }),
        entities: JSON.stringify({
          illusts: {},
          novels: { 5: { id: 5, user: 6 } },
          users: { 6: { id: 6 } },
          novelComments: { 1: { id: 1 } },
          userProfiles: { 6: { id: 6 } },
        }),
        _persist: JSON.stringify({ version: 1, rehydrated: true }),
      }),
    );
    const { store } = await launch();
    const { entities, browsingHistoryNovels } = store.getState();
    expect(browsingHistoryNovels.items).toEqual([5]);
    expect(entities.novels).toEqual({ 5: { id: 5, user: 6 } });
    expect(entities.novelComments).toEqual({});
    expect(entities.userProfiles).toEqual({});
    await tick(5000);
    expect(savedSlice('entities').novelComments).toEqual({});
    expect(savedSlice('entities').novels).toEqual({ 5: { id: 5, user: 6 } });
  });

  test.each([
    ['mismatched user id', { id: 888 }],
    ['missing user id', { name: 'broken' }],
  ])(
    'initial v5 fallback defers malformed mute source and keeps legacy keys (%s)',
    async (_name, legacyUser) => {
      const oldRoot = JSON.stringify({
        muteUsers: JSON.stringify({ items: [999] }),
        searchHistory: JSON.stringify({ items: ['from-v5'] }),
        _persist: JSON.stringify({ version: 1, rehydrated: true }),
      });
      const entityKey = 'reduxPersist:entities';
      const raw = new Map([
        ['persist:root', oldRoot],
        [entityKey, JSON.stringify({
          users: { 999: legacyUser }, illusts: {}, novels: {},
        })],
      ]);
      const legacyStorage = {
        getItem: async (key) => raw.get(key) ?? null,
        getAllKeys: async () => Array.from(raw.keys()),
        removeMany: async (keys) => keys.forEach((key) => raw.delete(key)),
      };

      const app = await launch({ legacyStorage });

      expect(app.store.getState().muteUsers.items).toEqual([]);
      expect(history(app)).toEqual(['from-v5']);
      expect(raw.get('persist:root')).toBe(oldRoot);
      expect(raw.get(entityKey)).toBe(
        JSON.stringify({
          users: { 999: legacyUser }, illusts: {}, novels: {},
        }),
      );
    },
  );

  test('initial v5 fallback materializes a matching primitive mute id', async () => {
    const oldRoot = JSON.stringify({
      muteUsers: JSON.stringify({ items: [999] }),
      _persist: JSON.stringify({ version: 1, rehydrated: true }),
    });
    const entityKey = 'reduxPersist:entities';
    const legacyStorage = {
      getItem: async (key) => ({
        'persist:root': oldRoot,
        [entityKey]: JSON.stringify({
          users: { 999: { id: '999', name: 'U999' } },
          illusts: {},
          novels: {},
        }),
      })[key] ?? null,
      getAllKeys: async () => ['persist:root', entityKey],
      removeMany: async () => {},
    };

    const app = await launch({ legacyStorage });
    expect(app.store.getState().muteUsers.items).toEqual([
      { id: '999', name: 'U999', profile_image_urls: undefined },
    ]);
  });

});
