/* eslint-disable no-console */

// getStoredStateV4(v4Config) based from https://github.com/rt2zz/redux-persist/blob/master/src/integration/getStoredStateMigrateV4.js

import { getStoredState } from 'redux-persist';
import RNFetchBlob from 'react-native-blob-util';

const KEY_PREFIX = 'reduxPersist:';

function hasLocalStorage() {
  if (typeof window !== 'object' || !('localStorage' in window)) {
    return false;
  }

  try {
    const storage = window.localStorage;
    const testKey = `redux-persist localStorage test`;
    storage.setItem(testKey, 'test');
    storage.getItem(testKey);
    storage.removeItem(testKey);
  } catch (e) {
    if (process.env.NODE_ENV !== 'production')
      console.warn(
        `redux-persist localStorage test failed, persistence will be disabled.`,
      );
    return false;
  }
  return true;
}

const noop = () => /* noop */ null;
const noStorage = {
  getItem: noop,
  setItem: noop,
  removeItem: noop,
  getAllKeys: noop,
};
const createAsyncLocalStorage = () => {
  if (!hasLocalStorage()) return noStorage;
  const { localStorage } = window;
  return {
    getAllKeys(cb) {
      try {
        const keys = [];
        for (let i = 0; i < localStorage.length; i += 1) {
          keys.push(localStorage.key(i));
        }
        cb(null, keys);
      } catch (e) {
        cb(e);
      }
    },
    getItem(key, cb) {
      try {
        const s = localStorage.getItem(key);
        cb(null, s);
      } catch (e) {
        cb(e);
      }
    },
    setItem(key, string, cb) {
      try {
        localStorage.setItem(key, string);
        cb(null);
      } catch (e) {
        cb(e);
      }
    },
    removeItem(key, cb) {
      try {
        localStorage.removeItem(key);
        cb && cb(null); // eslint-disable-line no-unused-expressions
      } catch (e) {
        cb(e);
      }
    },
  };
};

function callStorageMethod(storage, methodName, ...args) {
  return new Promise((resolve, reject) => {
    const fn = storage && storage[methodName];
    if (typeof fn !== 'function') {
      resolve(undefined);
      return;
    }
    let settled = false;
    const done = (err, result) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(result);
    };
    try {
      const maybePromise =
        fn.length > args.length
          ? fn.call(storage, ...args, done)
          : fn.call(storage, ...args);
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(
          (res) => done(null, res),
          (err) => done(err),
        );
      } else if (fn.length <= args.length) {
        done(null, maybePromise);
      }
    } catch (err) {
      done(err);
    }
  });
}

// Returns `{ state, failedKeys }`. `failedKeys` lists the legacy storage keys
// whose read failed: they were NOT restored and must not count as migrated.
// `onlyKeys` limits the restore to the given sub-keys (retry pass).
async function getStoredStateV4(v4Config, onlyKeys = null) {
  let storage = v4Config.storage || createAsyncLocalStorage();
  const deserializer =
    v4Config.serialize === false
      ? (data) => data
      : (serial: string) => JSON.parse(serial);
  const blacklist = v4Config.blacklist || [];
  const whitelist = v4Config.whitelist || false;
  const transforms = v4Config.transforms || [];
  const keyPrefix =
    v4Config.keyPrefix !== undefined ? v4Config.keyPrefix : KEY_PREFIX;

  // fallback getAllKeys to `keys` if present (LocalForage compatability)
  if (storage.keys && !storage.getAllKeys) {
    storage = { ...storage, getAllKeys: storage.keys };
  }

  function rehydrate(key: string, serialized: ?string) {
    let state = null;

    try {
      const data = serialized ? deserializer(serialized) : undefined;
      state = transforms.reduceRight(
        (subState, transformer) => transformer.out(subState, key),
        data,
      );
    } catch (err) {
      if (process.env.NODE_ENV !== 'production')
        console.warn(
          'redux-persist/getStoredState: Error restoring data for key:',
          key,
          err,
        );
    }

    return state;
  }

  function passWhitelistBlacklist(key) {
    if (whitelist && whitelist.indexOf(key) === -1) return false;
    if (blacklist.indexOf(key) !== -1) return false;
    return true;
  }

  function createStorageKey(key) {
    return `${keyPrefix}${key}`;
  }

  let allKeys;
  try {
    allKeys = (await callStorageMethod(storage, 'getAllKeys')) || [];
  } catch (error) {
    if (process.env.NODE_ENV !== 'production') {
      console.warn(
        'redux-persist/getStoredState: Error in storage.getAllKeys',
      );
    }
    throw error;
  }

  const persistKeys = allKeys
    .filter((key) => typeof key === 'string' && key.indexOf(keyPrefix) === 0)
    .map((key) => key.slice(keyPrefix.length));
  const keysToRestore = persistKeys
    .filter(passWhitelistBlacklist)
    .filter((key) => !onlyKeys || onlyKeys.indexOf(key) !== -1);
  const failedKeys = [];

  if (keysToRestore.length === 0) {
    return { state: undefined, failedKeys };
  }

  const restoredState = {};
  await Promise.all(
    keysToRestore.map(async (key) => {
      try {
        const serialized = await callStorageMethod(
          storage,
          'getItem',
          createStorageKey(key),
        );
        restoredState[key] = rehydrate(key, serialized);
      } catch (err) {
        failedKeys.push(createStorageKey(key));
        if (process.env.NODE_ENV !== 'production') {
          console.warn(
            'redux-persist/getStoredState: Error restoring data for key:',
            key,
            err,
          );
        }
      }
    }),
  );
  // These slices only make sense together: muteUsers ids and browsing
  // history are resolved/filtered through entities during migration and
  // persistence. If any of them failed, hold back the whole group so none
  // is migrated (and then deleted) in a broken form; it is retried together.
  const groupKeys = ENTITY_GROUP.map(createStorageKey);
  if (failedKeys.some((key) => groupKeys.indexOf(key) !== -1)) {
    ENTITY_GROUP.forEach((key) => {
      if (restoredState[key] !== undefined) {
        delete restoredState[key];
        failedKeys.push(createStorageKey(key));
      }
    });
  }
  return { state: restoredState, failedKeys: uniqueSorted(failedKeys) };
}

const ENTITY_GROUP = [
  'entities',
  'muteUsers',
  'browsingHistoryIllusts',
  'browsingHistoryNovels',
];

function mergeEntities(legacyEntities, fileEntities) {
  const legacy =
    legacyEntities && typeof legacyEntities === 'object' ? legacyEntities : {};
  const current =
    fileEntities && typeof fileEntities === 'object' ? fileEntities : {};
  const merged = { ...legacy, ...current };
  Object.keys(legacy).forEach((type) => {
    if (
      legacy[type] &&
      typeof legacy[type] === 'object' &&
      current[type] &&
      typeof current[type] === 'object'
    ) {
      merged[type] = { ...legacy[type], ...current[type] };
    }
  });
  return merged;
}

// Legacy keys whose read failed are recorded here (in the new file storage)
// before any new state is persisted, so a later launch retries them instead
// of treating them as migrated. A bare prefix entry (e.g. `reduxPersist:`)
// means every legacy key under that prefix is pending.
export const LEGACY_PENDING_KEY = 'pxviewLegacyMigrationPending';

const uniqueSorted = (keys) =>
  Array.from(new Set(keys.filter((k) => typeof k === 'string'))).sort();

const sameKeys = (a, b) =>
  JSON.stringify(uniqueSorted(a)) === JSON.stringify(uniqueSorted(b));

export function isPendingLegacyKey(key, pendingKeys) {
  return (pendingKeys || []).some(
    (pending) =>
      pending === key ||
      (pending.endsWith(':') &&
        typeof key === 'string' &&
        key.indexOf(pending) === 0),
  );
}

async function readPendingLegacyKeys(storage) {
  const raw = await callStorageMethod(storage, 'getItem', LEGACY_PENDING_KEY);
  if (raw == null || raw === '') {
    return [];
  }
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? uniqueSorted(parsed) : [];
}

export async function writePendingLegacyKeys(storage, keys) {
  const nextKeys = uniqueSorted(keys);
  if (!nextKeys.length) {
    if (storage && typeof storage.removeItem === 'function') {
      await callStorageMethod(storage, 'removeItem', LEGACY_PENDING_KEY);
    } else {
      await callStorageMethod(storage, 'setItem', LEGACY_PENDING_KEY, '[]');
    }
    return;
  }
  const serialized = JSON.stringify(nextKeys);
  await callStorageMethod(storage, 'setItem', LEGACY_PENDING_KEY, serialized);
  // redux-persist-filesystem-storage can resolve a failed write silently, so
  // only a read-back proves the record exists.
  const readBack = await callStorageMethod(
    storage,
    'getItem',
    LEGACY_PENDING_KEY,
  );
  if (readBack !== serialized) {
    throw new Error('legacy migration pending record was not persisted');
  }
}

function hasRestorableState(state) {
  return Boolean(
    state &&
      typeof state === 'object' &&
      Object.keys(state).some((key) => key !== '_persist'),
  );
}

// Restores state for the new file storage, migrating from legacy AsyncStorage
// (v5 `persist:root`, then v4 `reduxPersist:*`) when needed.
//
// `onResult` receives `{ source, state, pendingKeys, markerKeys, cleanupBlocked }`:
// - `pendingKeys`: legacy keys still not migrated after this launch (read
//   failed, or recorded earlier and not retried); cleanup must keep them.
// - `markerKeys`: what the pending record holds now (a superset of
//   `pendingKeys`); cleanup shrinks it only after deleting legacy keys.
// - `cleanupBlocked`: the pending record could not be read or written, so
//   cleanup must not delete any legacy key this launch.
export default function getStoredStateMigrateToFileSystemStorage(
  v5Config,
  v4Config,
  options = {},
) {
  const fileSystem = options.fileSystem || RNFetchBlob.fs;
  const onResult =
    typeof options.onResult === 'function' ? options.onResult : null;
  const v5Key = `persist:${v5Config.key}`;
  const v4Prefix =
    v4Config.keyPrefix !== undefined ? v4Config.keyPrefix : KEY_PREFIX;

  return async (currentConfig) => {
    const markerStorage = currentConfig && currentConfig.storage;
    const failed = new Set();
    const resolved = new Set();
    let previousPending = [];
    let markerReadable = true;

    const isV4Key = (key) => key.indexOf(v4Prefix) === 0;

    const recordV4Read = (failedKeys, attemptedKeys) => {
      failedKeys.forEach((key) => failed.add(key));
      resolved.add(v4Prefix);
      attemptedKeys.forEach((key) => {
        if (!failed.has(key)) {
          resolved.add(key);
        }
      });
    };

    const finish = async (source, state) => {
      const pendingKeys = uniqueSorted([
        ...failed,
        ...previousPending.filter((key) => !resolved.has(key)),
      ]);
      let markerKeys = previousPending;
      let cleanupBlocked = !markerReadable;
      // Grow the record before any new state is persisted; it only shrinks
      // after the matching legacy keys are deleted (see configureStore).
      const nextMarker = uniqueSorted([...previousPending, ...pendingKeys]);
      if (markerReadable && !sameKeys(nextMarker, previousPending)) {
        try {
          await writePendingLegacyKeys(markerStorage, nextMarker);
          markerKeys = nextMarker;
        } catch (_err) {
          cleanupBlocked = true;
        }
      }
      if (onResult) {
        onResult({ source, state, pendingKeys, markerKeys, cleanupBlocked });
      }
      return state;
    };

    // Re-read legacy keys that an earlier launch failed to read; they replace
    // the matching slices (still at defaults) of the migrated file state.
    const retryPending = async (fileState) => {
      let v5Slices = {};
      let v4Slices = {};
      if (previousPending.indexOf(v5Key) !== -1) {
        try {
          const restored = await getStoredState(v5Config);
          resolved.add(v5Key);
          if (hasRestorableState(restored)) {
            const { _persist, ...slices } = restored;
            v5Slices = slices;
          }
        } catch (_err) {
          failed.add(v5Key);
        }
      }
      const v4Pending = previousPending.filter(isV4Key);
      if (v4Pending.length) {
        let onlyKeys = null;
        if (v4Pending.indexOf(v4Prefix) === -1) {
          onlyKeys = v4Pending.map((key) => key.slice(v4Prefix.length));
          if (onlyKeys.some((key) => ENTITY_GROUP.indexOf(key) !== -1)) {
            onlyKeys = uniqueSorted([...onlyKeys, ...ENTITY_GROUP]);
          }
        }
        try {
          const { state, failedKeys } = await getStoredStateV4(
            v4Config,
            onlyKeys,
          );
          v4Slices = state || {};
          recordV4Read(failedKeys, v4Pending);
        } catch (_err) {
          failed.add(v4Prefix);
        }
      }
      const { entities: legacyEntities, ...v4Rest } = v4Slices;
      const retried = { ...v4Rest, ...v5Slices };
      if (!Object.keys(retried).length && !legacyEntities) {
        return fileState;
      }
      // Drop `_persist` so the version migrations run over the merged legacy
      // slices, as on a direct v4/v5 migration (they are idempotent).
      const { _persist, ...fileSlices } = fileState;
      const merged = { ...fileSlices, ...retried };
      if (legacyEntities && !v5Slices.entities) {
        // Entities already migrated may be newer: keep them, fill the gaps.
        merged.entities = mergeEntities(legacyEntities, fileSlices.entities);
      }
      return merged;
    };

    let fileStoreExists = false;
    try {
      const documentDir = fileSystem?.dirs?.DocumentDir;
      if (documentDir != null && typeof fileSystem.exists === 'function') {
        fileStoreExists = await fileSystem.exists(
          `${documentDir}/persistStore`,
        );
      }
    } catch (_err) {
      fileStoreExists = false;
    }

    try {
      previousPending = await readPendingLegacyKeys(markerStorage);
    } catch (_err) {
      markerReadable = false;
    }

    if (fileStoreExists) {
      try {
        const fileState = await getStoredState(currentConfig);
        if (hasRestorableState(fileState)) {
          const state = previousPending.length
            ? await retryPending(fileState)
            : fileState;
          return finish('filesystem', state);
        }
      } catch (_err) {
        // Fall back to legacy AsyncStorage stores when file storage is unreadable.
      }
    }

    try {
      const v5State = await getStoredState(v5Config);
      resolved.add(v5Key);
      if (hasRestorableState(v5State)) {
        return finish('asyncstorage_v5', v5State);
      }
    } catch (_err) {
      // Fall back to v4 AsyncStorage migration when v5 key is unreadable.
      failed.add(v5Key);
    }

    try {
      const { state: v4State, failedKeys } = await getStoredStateV4(v4Config);
      recordV4Read(failedKeys, previousPending.filter(isV4Key));
      if (hasRestorableState(v4State)) {
        return finish('asyncstorage_v4', v4State);
      }
    } catch (_err) {
      // Listing legacy keys failed: every v4 key stays pending.
      failed.add(v4Prefix);
    }

    return finish('empty', undefined);
  };
}
