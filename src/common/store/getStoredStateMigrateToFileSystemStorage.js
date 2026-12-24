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
      throw err;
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
    .filter((key) => !onlyKeys || onlyKeys.indexOf(key) !== -1)
    .filter((key) => {
      const storageKey = createStorageKey(key);
      const skipConfirmed = v4Config && v4Config.skipConfirmedKeys;
      const forceRestore = v4Config && v4Config.forceRestoreKeys;
      return (forceRestore && forceRestore.includes(storageKey)) ||
        !skipConfirmed || !isConfirmedLegacyKey(storageKey, skipConfirmed);
    });
  const failedKeys = [];
  const transientFailedKeys = [];

  if (keysToRestore.length === 0) {
    return { state: undefined, failedKeys, succeededKeys: [], allKeys };
  }

  const restoredState = {};
  const succeededSet = new Set();
  await Promise.all(
    keysToRestore.map(async (key) => {
      const storageKey = createStorageKey(key);
      let serialized;
      try {
        serialized = await callStorageMethod(storage, 'getItem', storageKey);
      } catch (err) {
        failedKeys.push(storageKey);
        transientFailedKeys.push(storageKey);
        if (process.env.NODE_ENV !== 'production') {
          console.warn(
            'redux-persist/getStoredState: Error restoring data for key:',
            key,
            err,
          );
        }
        return;
      }
      try {
        restoredState[key] = rehydrate(key, serialized);
        succeededSet.add(storageKey);
      } catch (_err) {
        // Permanent parse/deserialization failure (e.g. corrupt JSON): keep the
        // raw legacy key in `failedKeys` so cleanup never deletes it, without
        // holding back readable ENTITY_GROUP peers as if the read were transient.
        failedKeys.push(storageKey);
      }
    }),
  );
  // These slices only make sense together: muteUsers ids and browsing
  // history are resolved/filtered through entities during migration and
  // persistence. If any of them hit a transient read failure, hold back the
  // whole group so none is migrated (and then deleted) in a broken form; it is
  // retried together. Permanent parse corruption does not self-heal on retry,
  // so it only retains the corrupt key itself.
  const groupKeys = ENTITY_GROUP.map(createStorageKey);
  if (transientFailedKeys.some((key) => groupKeys.indexOf(key) !== -1)) {
    ENTITY_GROUP.forEach((key) => {
      const storageKey = createStorageKey(key);
      succeededSet.delete(storageKey);
      if (restoredState[key] !== undefined) {
        delete restoredState[key];
        failedKeys.push(storageKey);
      }
    });
  }
  return {
    state: restoredState,
    failedKeys: uniqueSorted(failedKeys),
    succeededKeys: uniqueSorted(Array.from(succeededSet)),
    allKeys,
  };
}

const ENTITY_GROUP = [
  'entities',
  'muteUsers',
  'browsingHistoryIllusts',
  'browsingHistoryNovels',
];

const BROWSING_HISTORY_ENTITY_TYPE = {
  browsingHistoryIllusts: 'illusts',
  browsingHistoryNovels: 'novels',
};

function hasBrowsingHistoryEntity(entities, sliceKey, id) {
  const entityType = BROWSING_HISTORY_ENTITY_TYPE[sliceKey];
  if (!entityType || !entities || typeof entities !== 'object') {
    return false;
  }
  const collection = entities[entityType];
  const users = entities.users;
  const entry = collection && collection[id];
  return Boolean(entry && entry.user && users && users[entry.user]);
}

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

const ITEMS_MERGE_SLICES = new Set([
  'searchHistory',
  'highlightTags',
  'muteTags',
  'browsingHistoryIllusts',
  'browsingHistoryNovels',
]);

function mergeItemsSlice(legacySlice, fileSlice) {
  if (!legacySlice || typeof legacySlice !== 'object') {
    return fileSlice;
  }
  if (!fileSlice || typeof fileSlice !== 'object') {
    return legacySlice;
  }
  const fileItems = Array.isArray(fileSlice.items) ? fileSlice.items : [];
  const legacyItems = Array.isArray(legacySlice.items) ? legacySlice.items : [];
  const seen = new Set(fileItems);
  const mergedItems = [
    ...fileItems,
    ...legacyItems.filter((item) => !seen.has(item)),
  ];
  return {
    ...legacySlice,
    ...fileSlice,
    items: mergedItems,
  };
}

function getMuteUserKey(item) {
  const rawId = item && typeof item === 'object' ? item.id : item;
  if (rawId === null || rawId === undefined) {
    return null;
  }
  const str = String(rawId).trim();
  return str.length > 0 ? str : null;
}

function isValidMuteUserId(value) {
  return (
    (typeof value === 'string' && value.trim().length > 0) ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}

function normalizeMuteUsersSlice(slice, entities) {
  if (!slice || !Array.isArray(slice.items)) {
    return { slice, unresolved: false };
  }
  const users = (entities && entities.users) || {};
  let unresolved = false;
  const items = slice.items.map((item) => {
    if (item && typeof item === 'object') {
      if (!isValidMuteUserId(item.id)) unresolved = true;
      return item;
    }
    if (!isValidMuteUserId(item)) {
      unresolved = true;
      return item;
    }
    const user = Object.prototype.hasOwnProperty.call(users, item)
      ? users[item]
      : null;
    if (
      !user ||
      !isValidMuteUserId(user.id) ||
      String(user.id).trim() !== String(item).trim()
    ) {
      unresolved = true;
      return item;
    }
    return {
      id: user.id,
      name: user.name,
      profile_image_urls: user.profile_image_urls,
    };
  });
  return { slice: { ...slice, items }, unresolved };
}

function hasUnresolvedMuteUsers(state) {
  return normalizeMuteUsersSlice(
    state && state.muteUsers,
    state && state.entities,
  ).unresolved;
}

function mergeMuteUsers(legacySlice, fileSlice) {
  if (!legacySlice || typeof legacySlice !== 'object') {
    return fileSlice;
  }
  if (!fileSlice || typeof fileSlice !== 'object') {
    return legacySlice;
  }
  const fileItems = Array.isArray(fileSlice.items) ? fileSlice.items : [];
  const legacyItems = Array.isArray(legacySlice.items) ? legacySlice.items : [];
  const seen = new Set();
  const mergedItems = [];
  const appendUnique = (items) => {
    items.forEach((item) => {
      const idKey = getMuteUserKey(item);
      if (!idKey || seen.has(idKey)) {
        return;
      }
      seen.add(idKey);
      mergedItems.push(item);
    });
  };
  appendUnique(fileItems);
  appendUnique(legacyItems);
  return {
    ...legacySlice,
    ...fileSlice,
    items: mergedItems,
  };
}

function normalizeLegacyAuth(authSlice) {
  if (authSlice && typeof authSlice === 'object' && authSlice.user == null) {
    return { ...authSlice, loggedOut: true };
  }
  return authSlice;
}

const getSessionGeneration = (authSlice) => {
  if (
    !authSlice ||
    !Object.prototype.hasOwnProperty.call(authSlice, 'sessionGeneration') ||
    typeof authSlice.sessionGeneration !== 'number' ||
    !Number.isInteger(authSlice.sessionGeneration) ||
    authSlice.sessionGeneration < 0
  ) {
    return null;
  }
  return authSlice.sessionGeneration;
};

// Baseline field listing the slices already written from v5 (first launch or
// a later retry); a v4-only value read afterwards never replaces them.
const BASELINE_V5_KEYS = '_v5Keys';
// Baseline field listing collection slices already merged from a retried
// persist:root, so a root kept for another slice is not re-merged each launch.
const BASELINE_V5_WRITTEN = '_v5Written';
// Baseline field listing item ids already merged from a kept v4 browsing
// history key (kept because corrupt/pending entities prevented migrating all
// ids), so entries the user clears or removes later do not resurrect.
const BASELINE_V4_HISTORY_WRITTEN = '_v4HistoryWritten';

const COLLECTION_SLICES = new Set([
  'entities',
  'muteUsers',
  ...ITEMS_MERGE_SLICES,
]);

// Key-order-insensitive structural equality for persisted JSON values.
function stableStringify(value) {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
      .join(',')}}`;
  }
  return value === undefined ? 'undefined' : JSON.stringify(value);
}

const sameValue = (a, b) => stableStringify(a) === stableStringify(b);

const isPlainRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

// The single rule for a legacy slice recovered on a retry launch. Returns the
// value to rehydrate, whether the legacy value was written into it
// (`written`), and whether the legacy key may later be deleted (`confirmed`).
// A legacy key is confirmed only when its value was written; a value that is
// not written keeps its key for the next launch, even if the file happens to
// hold an equal value.
//
// - Collections (lists, muteUsers, entities) are unioned, file entries first,
//   so the legacy entries are always contained.
// - Every other slice (auth, settings): if the file value still equals the
//   first-launch baseline (post-migrate, pre-user-edit) — or, without a
//   baseline, is absent or the reducer default — the user has not touched it
//   and the legacy value is written. Otherwise the user's value is kept and
//   the legacy key is kept for the next launch.
//
// Generation priority (v5 over v4): a slice that the first launch already
// restored from v5 is never replaced by a v4-only value read later; that v4
// value is superseded, exactly as when both generations are read together.
function mergeRetriedSlice(
  key,
  legacySlice,
  fileSlice,
  { baseline, fileForm, defaultForm, fromV4Only = false },
) {
  if (legacySlice === undefined) {
    return { value: fileSlice, written: false, confirmed: true };
  }
  if (fileSlice === undefined) {
    return { value: legacySlice, written: true, confirmed: true };
  }
  const restoredFromV5 =
    baseline &&
    Array.isArray(baseline[BASELINE_V5_KEYS]) &&
    baseline[BASELINE_V5_KEYS].indexOf(key) !== -1;
  if (fromV4Only && restoredFromV5 && !COLLECTION_SLICES.has(key)) {
    // Superseded by the newer generation already written (rule 1), exactly
    // as when v4 and v5 are read together; the stale v4 key may go.
    return { value: fileSlice, written: false, confirmed: true };
  }
  const merge = (value) => ({ value, written: true, confirmed: true });
  if (key === 'entities') {
    return merge(mergeEntities(legacySlice, fileSlice));
  }
  if (key === 'muteUsers') {
    return merge(mergeMuteUsers(legacySlice, fileSlice));
  }
  if (ITEMS_MERGE_SLICES.has(key)) {
    return merge(mergeItemsSlice(legacySlice, fileSlice));
  }
  const hasBaseline =
    baseline && Object.prototype.hasOwnProperty.call(baseline, key);
  // Both sides are in persisted form (see `toPersistedForm`), so runtime
  // fields the reducers reset on REHYDRATE never count as a user edit.
  const untouched =
    fileForm !== undefined &&
    (hasBaseline
      ? sameValue(fileForm, baseline[key])
      : defaultForm !== undefined && sameValue(fileForm, defaultForm));
  if (untouched) {
    return merge(legacySlice);
  }

  if (key === 'auth' && baseline && baseline.auth) {
    const baselineGeneration = getSessionGeneration(baseline.auth);
    const fileGeneration = getSessionGeneration(fileSlice);
    if (baselineGeneration === null || fileGeneration === null) {
      // Old or malformed auth records have no reliable ordering. Preserve the
      // current file session and keep the legacy key for a future retry.
      return { value: fileSlice, written: false, confirmed: false };
    }
    if (fileGeneration > baselineGeneration) {
      // A successful login or logout after the first migration is an explicit
      // user decision. Keep it over a delayed v5 value, even when the account
      // id is unchanged. The legacy key remains pending for a later cleanup.
      return { value: fileSlice, written: false, confirmed: false };
    }
  }

  if (key === 'auth' && baseline && baseline.auth) {
    const baselineUserId = baseline.auth.user?.id;
    const fileUserId = fileSlice.user?.id;
    const legacyUserId = legacySlice.user?.id;
    const fileStillUsesMigratedAccount =
      baselineUserId != null &&
      fileUserId != null &&
      String(fileUserId) === String(baselineUserId);

    if (fileStillUsesMigratedAccount) {
      // A delayed v5 logout is an explicit session decision and must win over
      // an access-token refresh that happened after the first launch.
      if (legacySlice.user == null || legacySlice.loggedOut) {
        return merge(legacySlice);
      }
      // Refreshing the same account changes only credentials and timestamps.
      // Keep the newest valid token already persisted in the file store while
      // confirming the legacy slice so it cannot block cleanup forever.
      if (
        legacyUserId != null &&
        String(legacyUserId) === String(baselineUserId)
      ) {
        return merge(fileSlice);
      }
      // A different legacy account is a newer login state than the migrated
      // account, so it should replace the file value.
      return merge(legacySlice);
    }
  }

  return { value: fileSlice, written: false, confirmed: false };
}

// Legacy keys whose read failed are recorded here (in the new file storage)
// before any new state is persisted, so a later launch retries them instead
// of treating them as migrated. A bare prefix entry (e.g. `reduxPersist:`)
// means every legacy key under that prefix is pending.
export const LEGACY_PENDING_KEY = 'pxviewLegacyMigrationPending';
export const LEGACY_CONFIRMED_KEY = 'pxviewLegacyMigrationConfirmed';
export const LEGACY_BASELINE_KEY = 'pxviewLegacyMigrationBaseline';
const LEGACY_V4_HISTORY_QUARANTINE_KEY = 'pxviewLegacyV4HistoryQuarantine';
const QUARANTINE_PENDING_PREFIX = `${LEGACY_V4_HISTORY_QUARANTINE_KEY}/`;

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

export function isConfirmedLegacyKey(key, confirmedKeys) {
  return isPendingLegacyKey(key, confirmedKeys);
}

async function readKeyArray(storage, storageKey) {
  const raw = await callStorageMethod(storage, 'getItem', storageKey);
  if (raw == null || raw === '') {
    return null;
  }
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? uniqueSorted(parsed) : null;
}

async function writeVerifiedJson(
  storage,
  storageKey,
  value,
  removeWhenEmptyArray = true,
) {
  const shouldRemove =
    value == null ||
    (removeWhenEmptyArray && Array.isArray(value) && !value.length);
  if (shouldRemove) {
    if (storage && typeof storage.removeItem === 'function') {
      await callStorageMethod(storage, 'removeItem', storageKey);
    } else if (removeWhenEmptyArray) {
      await callStorageMethod(storage, 'setItem', storageKey, '[]');
    }
    return;
  }
  const serialized = JSON.stringify(value);
  await callStorageMethod(storage, 'setItem', storageKey, serialized);
  // redux-persist-filesystem-storage can resolve a failed write silently, so
  // only a read-back proves the record exists.
  const readBack = await callStorageMethod(storage, 'getItem', storageKey);
  if (readBack !== serialized) {
    throw new Error(`legacy migration record ${storageKey} was not persisted`);
  }
}

async function readPendingLegacyKeys(storage) {
  return (await readKeyArray(storage, LEGACY_PENDING_KEY)) || [];
}

export async function writePendingLegacyKeys(storage, keys) {
  return writeVerifiedJson(
    storage,
    LEGACY_PENDING_KEY,
    uniqueSorted(keys),
    true,
  );
}

export async function readConfirmedLegacyKeys(storage) {
  return readKeyArray(storage, LEGACY_CONFIRMED_KEY);
}

export async function writeConfirmedLegacyKeys(storage, keys) {
  return writeVerifiedJson(
    storage,
    LEGACY_CONFIRMED_KEY,
    uniqueSorted(keys),
    true,
  );
}

export class MigrationBaselineReadError extends Error {}

export async function readMigrationBaseline(storage) {
  try {
    const raw = await callStorageMethod(storage, 'getItem', LEGACY_BASELINE_KEY);
    // null/undefined means missing. Empty/truncated text and failed reads do not.
    if (raw == null) return null;
    const baseline = JSON.parse(raw);
    const ids = isPlainRecord(baseline) && baseline[BASELINE_V4_HISTORY_WRITTEN];
    const validIds = (values) =>
      Array.isArray(values) &&
      values.every((id) => typeof id === 'string' || Number.isFinite(id));
    if (
      !isPlainRecord(baseline) ||
      (ids !== undefined &&
        (!isPlainRecord(ids) || !Object.values(ids).every(validIds))) ||
      [BASELINE_V5_KEYS, BASELINE_V5_WRITTEN].some(
        (key) => baseline[key] !== undefined &&
          !(Array.isArray(baseline[key]) && baseline[key].every((s) => typeof s === 'string')),
      )
    ) {
      throw new Error('invalid legacy migration baseline');
    }
    return baseline;
  } catch (_err) {
    // Distinguish a failed read from a genuinely absent receipt or a later
    // failed write, so the scalar-only fallback can remain conservative.
    throw new MigrationBaselineReadError('legacy migration baseline could not be read');
  }
}

export async function writeMigrationBaseline(storage, baseline) {
  return writeVerifiedJson(storage, LEGACY_BASELINE_KEY, baseline, false);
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
// `onResult` receives `{ source, state, pendingKeys, markerKeys, migratedKeys, cleanupBlocked }`:
// - `pendingKeys`: legacy keys still not migrated after this launch (read
//   failed, or recorded earlier and not retried); cleanup must keep them.
// - `markerKeys`: what the pending record holds now (a superset of
//   `pendingKeys`); cleanup shrinks it only after deleting legacy keys.
// - `migratedKeys`: legacy keys/prefixes confirmed read and included in `state`
//   on this launch; cleanup only deletes keys covered by a persisted receipt.
// - `cleanupBlocked`: the pending record could not be read or written, so
//   cleanup must not delete any legacy key this launch.
// Fold the slices a retry wrote into the baseline. Called only after the
// written state was read back from disk, so a crash before that leaves the
// old baseline and the next launch simply redoes the same write.
export async function applyMigrationBaselinePatch(storage, patch) {
  if (!patch) {
    return;
  }
  const current = (await readMigrationBaseline(storage)) || {};
  const union = (field, keys) =>
    uniqueSorted([
      ...(Array.isArray(current[field]) ? current[field] : []),
      ...(keys || []),
    ]);
  const nextBaseline = {
    ...current,
    ...patch.slices,
    [BASELINE_V5_KEYS]: union(BASELINE_V5_KEYS, patch.v5Keys),
    [BASELINE_V5_WRITTEN]: union(BASELINE_V5_WRITTEN, patch.v5Written),
  };
  if (patch.v4HistoryWritten && typeof patch.v4HistoryWritten === 'object') {
    const prevWritten =
      current[BASELINE_V4_HISTORY_WRITTEN] &&
      typeof current[BASELINE_V4_HISTORY_WRITTEN] === 'object'
        ? current[BASELINE_V4_HISTORY_WRITTEN]
        : {};
    const mergedWritten = { ...prevWritten };
    Object.keys(patch.v4HistoryWritten).forEach((sliceKey) => {
      const prevIds = Array.isArray(prevWritten[sliceKey])
        ? prevWritten[sliceKey].map(String)
        : [];
      const nextIds = Array.isArray(patch.v4HistoryWritten[sliceKey])
        ? patch.v4HistoryWritten[sliceKey].map(String)
        : [];
      const combined = uniqueSorted([...prevIds, ...nextIds]);
      if (combined.length) {
        mergedWritten[sliceKey] = combined;
      }
    });
    if (Object.keys(mergedWritten).length) {
      nextBaseline[BASELINE_V4_HISTORY_WRITTEN] = mergedWritten;
    }
  }
  await writeMigrationBaseline(storage, nextBaseline);
}

export default function getStoredStateMigrateToFileSystemStorage(
  v5Config,
  v4Config,
  options = {},
) {
  const fileSystem = options.fileSystem || RNFetchBlob.fs;
  // Maps a state to exactly what this app would write to file storage after
  // rehydrating it: version migrations, REHYDRATE through the real reducers
  // and reconciler, the persist whitelist, transforms and JSON. The baseline
  // and every comparison use this one form (configureStore supplies it).
  const toPersistedForm =
    typeof options.toPersistedForm === 'function'
      ? options.toPersistedForm
      : async (state) => {
          const { _persist, ...slices } = state || {};
          return JSON.parse(JSON.stringify(slices));
        };
  const onResult =
    typeof options.onResult === 'function' ? options.onResult : null;
  const v5Key = `persist:${v5Config.key}`;
  const v4Prefix =
    v4Config.keyPrefix !== undefined ? v4Config.keyPrefix : KEY_PREFIX;

  return async (currentConfig) => {
    const markerStorage = currentConfig && currentConfig.storage;
    const failed = new Set();
    const resolved = new Set();
    const succeeded = new Set();
    let previousPending = [];
    let previousConfirmed = null;
    let markerReadable = true;
    let v5Migrated = false;
    let v4Attempted = false;
    let knownV4Keys = null;
    const quarantinedV4History = new Set();
    let historyQuarantineReadable = true;
    let historyQuarantinePresent = false;
    let historyQuarantineChanged = false;
    let fallbackHistoryKeys = [];
    // Slices this launch restored from a readable v5 root (first launch only).
    let v5SliceKeys = [];
    // V5 slices written into the first file snapshot, excluding deferred mute data.
    let initialV5Written = [];
    // Browsing history ids migrated from a kept v4 key during initial migration.
    let initialV4HistoryWritten = null;
    // Baseline changes from slices a retry wrote; applied by configureStore
    // only after the written state is verified on disk.
    let baselinePatch = null;
    let baseline;

    const isV4Key = (key) => key.indexOf(v4Prefix) === 0;
    const entitiesV4Key = `${v4Prefix}entities`;
    const isEntitiesPending = () =>
      failed.has(entitiesV4Key) ||
      failed.has(v4Prefix) ||
      isPendingLegacyKey(
        entitiesV4Key,
        previousPending.filter((key) => !resolved.has(key)),
      );

    // A v4 ID first seen without a usable entity/user is a cold-backup entry.
    // Keep its raw key, but never restore that ID from v4 merely because a
    // search or another session later populates the entity cache. Explicit
    // visits still add history through the normal Redux actions.
    const filterOrphanV4HistorySlices = (
      v4State,
      availableEntities,
      previouslyWritten = null,
    ) => {
      const newlyWritten = {};
      const entitiesPending = isEntitiesPending();
      // A temporary v5 failure is not proof an older ID has no entity.
      const v5StillPending =
        failed.has(v5Key) ||
        (!resolved.has(v5Key) && isPendingLegacyKey(v5Key, previousPending));
      if (!v4State) {
        return { state: v4State, newlyWritten };
      }
      const nextState = { ...v4State };
      Object.keys(BROWSING_HISTORY_ENTITY_TYPE).forEach((sliceKey) => {
        const slice = nextState[sliceKey];
        if (!slice || typeof slice !== 'object' || !Array.isArray(slice.items)) {
          return;
        }
        const writtenList =
          previouslyWritten && Array.isArray(previouslyWritten[sliceKey])
            ? previouslyWritten[sliceKey].map(String)
            : [];
        const writtenSet = new Set(writtenList);
        // A previously retained raw list needs the same entity check even
        // when the old entities key has become readable. Never receipt an ID
        // that the persistence transform would discard as an orphan.
        const retainedHistory =
          entitiesPending || writtenSet.size > 0 ||
          slice.items.some((id) => quarantinedV4History.has(`${sliceKey}:${String(id)}`));
        const resolvedItems = slice.items.filter((id) => {
          if (!historyQuarantineReadable || !markerReadable) return false;
          const token = `${sliceKey}:${String(id)}`;
          if (quarantinedV4History.has(token)) return false;
          if (
            retainedHistory &&
            !hasBrowsingHistoryEntity(availableEntities, sliceKey, id)
          ) {
            if (!v5StillPending) {
              quarantinedV4History.add(token);
              historyQuarantineChanged = true;
            }
            return false;
          }
          return true;
        });
        const droppedAny = resolvedItems.length < slice.items.length;
        if (droppedAny) {
          succeeded.delete(`${v4Prefix}${sliceKey}`);
        }
        const freshItems = resolvedItems.filter(
          (id) => !writtenSet.has(String(id)),
        );
        if (!droppedAny && freshItems.length === slice.items.length) {
          return;
        }
        if (freshItems.length > 0) {
          nextState[sliceKey] = {
            ...slice,
            items: freshItems,
          };
          if (droppedAny) {
            newlyWritten[sliceKey] = uniqueSorted(freshItems.map(String));
          }
        } else {
          delete nextState[sliceKey];
        }
      });
      return { state: nextState, newlyWritten };
    };

    const recordV4Read = (failedKeys, succeededKeys, attemptedKeys) => {
      const failedList = failedKeys || [];
      const succeededList = succeededKeys || [];
      const attemptedList = attemptedKeys || [];
      if (failedList.length || succeededList.length || attemptedList.length) {
        v4Attempted = true;
      }
      failedList.forEach((key) => failed.add(key));
      succeededList.forEach((key) => succeeded.add(key));
      resolved.add(v4Prefix);
      attemptedList.forEach((key) => {
        if (!failed.has(key)) {
          resolved.add(key);
        }
      });
    };

    const buildInitialBaseline = (state) => toPersistedForm(state);

    const finish = async (source, state) => {
      let cleanupBlocked = !markerReadable || !historyQuarantineReadable;
      let baselineUnavailable = false;
      const initialHistory = source === 'filesystem' ? null : initialV4HistoryWritten;
      const hasInitialHistory = initialHistory && Object.keys(initialHistory).length > 0;
      const previousHistory = baseline && baseline[BASELINE_V4_HISTORY_WRITTEN];
      let initialHistoryVerified = !hasInitialHistory ||
        Boolean(previousHistory && Object.keys(initialHistory).every((key) =>
          initialHistory[key].every((id) =>
            (previousHistory[key] || []).map(String).includes(String(id)),
          ),
        ));
      if (historyQuarantineChanged) {
        try {
          await writeVerifiedJson(
            markerStorage,
            LEGACY_V4_HISTORY_QUARANTINE_KEY,
            uniqueSorted(Array.from(quarantinedV4History)),
            false,
          );
          fallbackHistoryKeys.forEach((key) => resolved.add(key));
        } catch (_err) {
          cleanupBlocked = true;
          baselineUnavailable = !markerReadable;
          // If this record cannot be verified, keep the exact decisions in
          // the already-verified pending receipt before Redux can write.
          quarantinedV4History.forEach((token) =>
            failed.add(`${QUARANTINE_PENDING_PREFIX}${token}`),
          );
        }
      }
      const pendingKeys = uniqueSorted([
        ...failed,
        ...previousPending.filter((key) => !resolved.has(key)),
      ]);
      const migratedSet = new Set();
      if (v5Migrated) {
        migratedSet.add(v5Key);
      }
      if (v4Attempted) {
        succeeded.forEach((key) => migratedSet.add(key));
      }
      const migratedKeys = uniqueSorted(Array.from(migratedSet));
      let markerKeys = previousPending;
      // Grow the record before any new state is persisted; it only shrinks
      // after the matching legacy keys are deleted (see configureStore).
      const nextMarker = uniqueSorted([...previousPending, ...pendingKeys]);
      if (markerReadable && !sameKeys(nextMarker, previousPending)) {
        try {
          await writePendingLegacyKeys(markerStorage, nextMarker);
          markerKeys = nextMarker;
        } catch (_err) {
          cleanupBlocked = true;
          baselineUnavailable = true;
        }
      }
      // Capture scalar/auth baseline strictly from the pre-edit migrated or
      // default state during initial migration—never from a later launch or
      // post-dispatch Redux store state.
      if (
        source !== 'filesystem' &&
        !cleanupBlocked &&
        markerStorage &&
        typeof markerStorage.setItem === 'function'
      ) {
        let shouldPersistBaseline = pendingKeys.length > 0 || hasInitialHistory;
        if (!shouldPersistBaseline && v4Config && v4Config.storage) {
          try {
            const allV4Keys =
              knownV4Keys ||
              (await callStorageMethod(v4Config.storage, 'getAllKeys')) ||
              [];
            shouldPersistBaseline = allV4Keys.some(
              (key) =>
                typeof key === 'string' &&
                isV4Key(key) &&
                !isConfirmedLegacyKey(key, migratedKeys),
            );
          } catch (_err) {
            shouldPersistBaseline = true;
          }
        }
        if (shouldPersistBaseline) {
          try {
            if (!baseline) {
              const initialBaseline = await buildInitialBaseline(state);
              if (v5SliceKeys.length) {
                initialBaseline[BASELINE_V5_KEYS] = v5SliceKeys;
              }
              const baselineV5Written = initialV5Written.filter(
                (key) => key !== 'entities',
              );
              if (baselineV5Written.length) {
                initialBaseline[BASELINE_V5_WRITTEN] = baselineV5Written;
              }
              if (
                initialV4HistoryWritten &&
                Object.keys(initialV4HistoryWritten).length
              ) {
                initialBaseline[BASELINE_V4_HISTORY_WRITTEN] =
                  initialV4HistoryWritten;
              }
              await writeMigrationBaseline(markerStorage, initialBaseline);
              initialHistoryVerified = true;
            } else if (!initialHistoryVerified) {
              await applyMigrationBaselinePatch(markerStorage, {
                slices: {}, v5Keys: [], v5Written: [],
                v4HistoryWritten: initialHistory,
              });
              initialHistoryVerified = true;
            }
          } catch (_err) {
            const replaySensitive = (key) =>
              key !== 'entities' && COLLECTION_SLICES.has(key);
            const hasReplayRisk =
              hasInitialHistory ||
              initialV5Written.some(replaySensitive) ||
              pendingKeys.some(
                (key) =>
                  key === v4Prefix ||
                  (isV4Key(key) &&
                    COLLECTION_SLICES.has(key.slice(v4Prefix.length))),
              ) ||
              (pendingKeys.includes(v5Key) &&
                Object.keys(state || {}).some(replaySensitive));
            if (hasReplayRisk) {
              cleanupBlocked = true;
              baselineUnavailable = true;
            }
          }
        }
      }
      // A skipped write (for example a failed pending or quarantine record)
      // is as unsafe as a failed write for newly imported retained IDs.
      if (!initialHistoryVerified) {
        cleanupBlocked = true;
        baselineUnavailable = true;
      }
      if (onResult) {
        onResult({
          source,
          state,
          pendingKeys,
          markerKeys,
          migratedKeys,
          cleanupBlocked,
          baselineUnavailable,
          baselinePatch,
          v5SliceKeys,
        });
      }
      return state;
    };

    const combineLegacyGeneration = (key, v4Value, v5Value) => {
      if (key === 'auth') {
        if (v5Value !== undefined) {
          return normalizeLegacyAuth(v5Value);
        }
        return v4Value;
      }
      if (v4Value === undefined) {
        return v5Value;
      }
      if (v5Value === undefined) {
        return v4Value;
      }
      if (key === 'entities') {
        return mergeEntities(v4Value, v5Value);
      }
      if (key === 'muteUsers') {
        return mergeMuteUsers(v4Value, v5Value);
      }
      if (ITEMS_MERGE_SLICES.has(key)) {
        return mergeItemsSlice(v4Value, v5Value);
      }
      return v5Value;
    };

    // Re-read legacy keys that an earlier launch failed to read (or never
    // confirmed), merging them onto the file state without clobbering writes
    // added after the upgrade.
    const retryPending = async (fileState) => {
      let v5Slices = {};
      let v4Slices = {};
      const shouldRetryV5 =
        previousPending.indexOf(v5Key) !== -1 ||
        !(
          Array.isArray(previousConfirmed) &&
          isConfirmedLegacyKey(v5Key, previousConfirmed)
        );
      if (shouldRetryV5) {
        try {
          const restored = await getStoredState(v5Config);
          resolved.add(v5Key);
          if (hasRestorableState(restored)) {
            const { _persist, ...slices } = restored;
            v5SliceKeys = Object.keys(slices);
            v5Slices = Object.prototype.hasOwnProperty.call(slices, 'auth')
              ? { ...slices, auth: normalizeLegacyAuth(slices.auth) }
              : slices;
            v5Migrated = true;
          }
        } catch (_err) {
          failed.add(v5Key);
        }
      }
      const v4Pending = previousPending.filter(isV4Key);
      // A deferred unreceipted v5 mute ID may need an entity source that a
      // previous cleanup confirmed but did not remove. The explicit pending
      // entity key overrides that confirmation for this retry only, without
      // reopening other confirmed history or settings.
      const rawMuteItems = v5Slices.muteUsers && v5Slices.muteUsers.items;
      const priorV5Written = (baseline && baseline[BASELINE_V5_WRITTEN]) || [];
      const forcePendingEntities =
        previousPending.includes(entitiesV4Key) &&
        !priorV5Written.includes('muteUsers') &&
        Array.isArray(rawMuteItems) &&
        rawMuteItems.some((item) => item != null && typeof item !== 'object');
      const shouldScanUnconfirmedV4 =
        v4Pending.indexOf(v4Prefix) !== -1 ||
        previousConfirmed === null ||
        (Array.isArray(previousConfirmed) &&
          !isConfirmedLegacyKey(v4Prefix, previousConfirmed));
      if (v4Pending.length || shouldScanUnconfirmedV4) {
        let onlyKeys = null;
        let skipConfirmedKeys = null;
        if (shouldScanUnconfirmedV4) {
          skipConfirmedKeys = previousConfirmed || [];
        } else if (v4Pending.indexOf(v4Prefix) === -1) {
          onlyKeys = v4Pending.map((key) => key.slice(v4Prefix.length));
          if (onlyKeys.some((key) => ENTITY_GROUP.indexOf(key) !== -1)) {
            onlyKeys = uniqueSorted([...onlyKeys, ...ENTITY_GROUP]);
          }
        }
        if (forcePendingEntities) {
          // In an exact/prefix-confirmed retry, avoid reopening other
          // confirmed members of ENTITY_GROUP expanded above.
          skipConfirmedKeys = previousConfirmed || [];
        }
        try {
          const { state, failedKeys, succeededKeys, allKeys } =
            await getStoredStateV4(
              skipConfirmedKeys
                ? {
                    ...v4Config,
                    skipConfirmedKeys,
                    ...(forcePendingEntities
                      ? { forceRestoreKeys: [entitiesV4Key] }
                      : {}),
                  }
                : v4Config,
              onlyKeys,
            );
          knownV4Keys = allKeys || null;
          v4Slices = state || {};
          const attempted = forcePendingEntities
            ? v4Pending.filter((key) =>
                key === entitiesV4Key ||
                !isConfirmedLegacyKey(key, skipConfirmedKeys),
              )
            : v4Pending;
          recordV4Read(failedKeys, succeededKeys, attempted);
        } catch (_err) {
          failed.add(v4Prefix);
        }
      }
      // Verify any non-whitelisted v4 key already covered by fileState (e.g.,
      // `reduxPersist:theme` left behind after an interrupted v5 migration).
      if (
        Array.isArray(previousConfirmed) &&
        isConfirmedLegacyKey(v5Key, previousConfirmed) &&
        v4Config &&
        v4Config.storage
      ) {
        try {
          const allV4Keys =
            (await callStorageMethod(v4Config.storage, 'getAllKeys')) || [];
          const whitelist = v4Config.whitelist || [];
          const coveredKeys = allV4Keys.filter((fullKey) => {
            if (typeof fullKey !== 'string' || !isV4Key(fullKey)) {
              return false;
            }
            if (
              isConfirmedLegacyKey(fullKey, previousConfirmed) ||
              succeeded.has(fullKey) ||
              failed.has(fullKey)
            ) {
              return false;
            }
            const sliceKey = fullKey.slice(v4Prefix.length);
            return (
              whitelist.indexOf(sliceKey) === -1 &&
              Object.prototype.hasOwnProperty.call(fileState, sliceKey) &&
              fileState[sliceKey] !== undefined
            );
          });
          await Promise.all(
            coveredKeys.map(async (fullKey) => {
              try {
                await callStorageMethod(v4Config.storage, 'getItem', fullKey);
                succeeded.add(fullKey);
                v4Attempted = true;
              } catch (_err) {
                failed.add(fullKey);
              }
            }),
          );
        } catch (_err) {
          // Leave unverified legacy keys untouched when key listing fails.
        }
      }
      if (!Object.keys(v4Slices).length && !Object.keys(v5Slices).length) {
        return fileState;
      }
      const v5Written =
        baseline && Array.isArray(baseline[BASELINE_V5_WRITTEN])
          ? baseline[BASELINE_V5_WRITTEN]
          : [];
      const v4HistoryWritten =
        baseline &&
        baseline[BASELINE_V4_HISTORY_WRITTEN] &&
        typeof baseline[BASELINE_V4_HISTORY_WRITTEN] === 'object'
          ? baseline[BASELINE_V4_HISTORY_WRITTEN]
          : null;
      const effectiveV5Entities =
        v5Written.indexOf('entities') !== -1 ? undefined : v5Slices.entities;
      // An older release (or an unverified quarantine write) may already
      // have marked v4 entities pending. In that case a warmed file cache
      // alone is not evidence that a retained legacy ID was safe to import.
      const trustFileEntities =
        historyQuarantinePresent ||
        (markerReadable && !isPendingLegacyKey(entitiesV4Key, previousPending));
      const availableEntities = mergeEntities(
        v4Slices.entities,
        mergeEntities(
          effectiveV5Entities,
          trustFileEntities ? fileState.entities : undefined,
        ),
      );
      const rawMuteEntities = mergeEntities(
        availableEntities,
        fileState.entities,
      );
      const rawV4Mute = normalizeMuteUsersSlice(
        v4Slices.muteUsers,
        rawMuteEntities,
      );
      const rawV5Mute = normalizeMuteUsersSlice(
        v5Slices.muteUsers,
        rawMuteEntities,
      );
      if (rawV4Mute.unresolved) {
        delete v4Slices.muteUsers;
        failed.add(`${v4Prefix}muteUsers`);
        succeeded.delete(`${v4Prefix}muteUsers`);
      } else if (rawV4Mute.slice) {
        v4Slices.muteUsers = rawV4Mute.slice;
      }
      if (rawV5Mute.unresolved && v5Written.indexOf('muteUsers') === -1) {
        delete v5Slices.muteUsers;
        v5Migrated = false;
        failed.add(v5Key);
        if (
          Object.prototype.hasOwnProperty.call(v4Slices, 'entities') ||
          !Array.isArray(knownV4Keys) ||
          knownV4Keys.includes(entitiesV4Key)
        ) {
          failed.add(entitiesV4Key);
          succeeded.delete(entitiesV4Key);
        }
      } else if (rawV5Mute.slice && v5Written.indexOf('muteUsers') === -1) {
        v5Slices.muteUsers = rawV5Mute.slice;
      }
      const filteredV4 = filterOrphanV4HistorySlices(
        v4Slices,
        availableEntities,
        v4HistoryWritten,
      );
      v4Slices = filteredV4.state || {};
      const newlyWrittenV4History = filteredV4.newlyWritten || {};
      // Normalize and validate mute users before merging. Every malformed
      // item defers the whole slice and keeps its raw source for retry.
      if (
        v5Written.indexOf('muteUsers') === -1 &&
        v5Slices.muteUsers &&
        Array.isArray(v5Slices.muteUsers.items)
      ) {
        const normalizedMute = normalizeMuteUsersSlice(
          v5Slices.muteUsers,
          mergeEntities(availableEntities, fileState.entities),
        );
        if (normalizedMute.unresolved) {
          delete v5Slices.muteUsers;
          v5Migrated = false;
          failed.add(v5Key);
          if (!knownV4Keys) {
            try {
              knownV4Keys = await callStorageMethod(
                v4Config.storage, 'getAllKeys',
              );
            } catch (_err) {
              knownV4Keys = null;
            }
          }
          if (
            Object.prototype.hasOwnProperty.call(v4Slices, 'entities') ||
            !Array.isArray(knownV4Keys) ||
            knownV4Keys.includes(entitiesV4Key)
          ) {
            failed.add(entitiesV4Key);
            succeeded.delete(entitiesV4Key);
          }
        } else if (normalizedMute.slice) {
          v5Slices.muteUsers = normalizedMute.slice;
        }
      }
      const combinedKeys = uniqueSorted([
        ...Object.keys(v4Slices),
        ...Object.keys(v5Slices),
      ]);
      if (!combinedKeys.length) {
        return fileState;
      }
      // Drop `_persist` so the version migrations run over the merged legacy
      // slices, as on a direct v4/v5 migration (they are idempotent).
      const { _persist, ...fileSlices } = fileState;
      const merged = { ...fileSlices };
      const persistedForm = async (state) => {
        try {
          return await toPersistedForm(state);
        } catch (_err) {
          // Without a comparable form nothing counts as untouched: the
          // user's value is kept and the legacy key stays for next launch.
          return null;
        }
      };
      const fileForms = (await persistedForm(fileSlices)) || {};
      const defaultForms = baseline ? {} : (await persistedForm({})) || {};
      const patch = {
        slices: {},
        v5Keys: [],
        v5Written: [],
        v4HistoryWritten: {},
      };
      combinedKeys.forEach((key) => {
        // A collection already merged from this kept root is not merged again,
        // so entries the user removed since then stay removed.
        const v5Value =
          COLLECTION_SLICES.has(key) && v5Written.indexOf(key) !== -1
            ? undefined
            : v5Slices[key];
        const legacySlice = combineLegacyGeneration(
          key,
          v4Slices[key],
          v5Value,
        );
        const result = mergeRetriedSlice(
          key,
          legacySlice,
          fileSlices[key],
          {
            baseline,
            fileForm: fileForms[key],
            defaultForm: defaultForms[key],
            fromV4Only: v5Value === undefined,
          },
        );
        merged[key] = result.value;
        if (result.written) {
          if (COLLECTION_SLICES.has(key)) {
            if (v5Value !== undefined) {
              patch.v5Written.push(key);
            }
            if (
              newlyWrittenV4History[key] &&
              newlyWrittenV4History[key].length
            ) {
              patch.v4HistoryWritten[key] = newlyWrittenV4History[key];
            }
          } else {
            // The written legacy value becomes the untouched reference, so a
            // later generation can still replace it (v5 after a late v4).
            patch.slices[key] = true;
            if (v5Value !== undefined) {
              patch.v5Keys.push(key);
            }
          }
        }
        if (!result.confirmed) {
          const v4StorageKey = `${v4Prefix}${key}`;
          if (succeeded.has(v4StorageKey)) {
            succeeded.delete(v4StorageKey);
          }
          if (Object.prototype.hasOwnProperty.call(v5Slices, key)) {
            v5Migrated = false;
          }
        }
      });
      const writtenScalars = Object.keys(patch.slices);
      if (writtenScalars.length) {
        // Store the written values in the same persisted form as the baseline.
        const mergedForms = await persistedForm(merged);
        writtenScalars.forEach((key) => {
          if (mergedForms && mergedForms[key] !== undefined) {
            patch.slices[key] = mergedForms[key];
          } else {
            delete patch.slices[key];
          }
        });
      }
      if (
        Object.keys(patch.slices).length ||
        patch.v5Keys.length ||
        patch.v5Written.length ||
        Object.keys(patch.v4HistoryWritten).length
      ) {
        baselinePatch = patch;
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
      // Not known: the read below tells whether there is a file.
      fileStoreExists = true;
    }

    try {
      baseline = await readMigrationBaseline(markerStorage);
    } catch (_err) {
      // The old list and the current file disagree after a user clears history.
      // Without its receipt we cannot tell a new ID from one already cleared.
      // Use the file alone, or an unsaved session if it too cannot be read.
      let state;
      try {
        state = await getStoredState(currentConfig);
      } catch (_fileError) {
        state = undefined;
      }
      if (onResult) {
        onResult({
          source: hasRestorableState(state) ? 'filesystem' : 'empty',
          state,
          cleanupBlocked: true,
          baselineUnavailable: true,
          pendingKeys: [], markerKeys: [], migratedKeys: [],
        });
      }
      return state;
    }

    try {
      previousPending = await readPendingLegacyKeys(markerStorage);
    } catch (_err) {
      markerReadable = false;
    }

    try {
      previousConfirmed = await readConfirmedLegacyKeys(markerStorage);
    } catch (_err) {
      previousConfirmed = null;
    }

    try {
      const raw = await callStorageMethod(
        markerStorage,
        'getItem',
        LEGACY_V4_HISTORY_QUARANTINE_KEY,
      );
      if (raw != null) {
        const tokens = JSON.parse(raw);
        if (
          !Array.isArray(tokens) ||
          tokens.some((token) => typeof token !== 'string')
        ) {
          throw new Error('invalid v4 history quarantine record');
        }
        tokens.forEach((token) => quarantinedV4History.add(token));
        historyQuarantinePresent = true;
      }
    } catch (_err) {
      // Never infer a retained v4 history key is safe to replay or delete
      // while its quarantine record cannot be read.
      historyQuarantineReadable = false;
    }

    fallbackHistoryKeys = previousPending.filter((key) =>
      key.startsWith(QUARANTINE_PENDING_PREFIX),
    );
    fallbackHistoryKeys.forEach((key) =>
      quarantinedV4History.add(key.slice(QUARANTINE_PENDING_PREFIX.length)),
    );
    historyQuarantineChanged =
      historyQuarantineReadable && fallbackHistoryKeys.length > 0;

    let brokenFileError = null;
    if (fileStoreExists) {
      // Not in the `try`: a file that cannot be read now is not a broken one,
      // so nothing may take its place.
      const text = await callStorageMethod(
        markerStorage,
        'getItem',
        `persist:${currentConfig.key}`,
      );
      try {
        const fileState = await getStoredState({
          ...currentConfig,
          storage: { getItem: async () => text },
        });
        if (hasRestorableState(fileState)) {
          const state = await retryPending(fileState);
          return finish('filesystem', state);
        }
      } catch (err) {
        // Fall back to legacy AsyncStorage stores when the file is broken.
        brokenFileError = err;
      }
    }

    try {
      const v5State = await getStoredState(v5Config);
      resolved.add(v5Key);
      if (hasRestorableState(v5State)) {
        v5Migrated = true;
        v5SliceKeys = Object.keys(v5State).filter((key) => key !== '_persist');
        initialV5Written = v5SliceKeys.slice();
        const normalizedV5State = Object.prototype.hasOwnProperty.call(
          v5State,
          'auth',
        )
          ? { ...v5State, auth: normalizeLegacyAuth(v5State.auth) }
          : v5State;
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
            const { state: rawV4State, failedKeys, succeededKeys, allKeys } =
              await getStoredStateV4(v4Config, onlyKeys);
            knownV4Keys = allKeys || null;
            recordV4Read(failedKeys, succeededKeys, v4Pending);
            const filteredV4 = filterOrphanV4HistorySlices(
              rawV4State,
              mergeEntities(
                rawV4State && rawV4State.entities,
                normalizedV5State.entities,
              ),
            );
            const v4State = filteredV4.state;
            if (Object.keys(filteredV4.newlyWritten).length) {
              initialV4HistoryWritten = filteredV4.newlyWritten;
            }
            if (hasRestorableState(v4State)) {
              const { _persist, ...v5Slices } = normalizedV5State;
              const combined = { ...v5Slices };
              Object.keys(v4State).forEach((key) => {
                combined[key] = combineLegacyGeneration(
                  key,
                  v4State[key],
                  v5Slices[key],
                );
              });
              const normalizedMute = normalizeMuteUsersSlice(
                combined.muteUsers,
                combined.entities,
              );
              if (!normalizedMute.unresolved) {
                if (normalizedMute.slice) {
                  combined.muteUsers = normalizedMute.slice;
                }
                return finish('asyncstorage_v5', combined);
              }
              delete combined.muteUsers;
              initialV5Written = v5SliceKeys.filter(
                (key) => key !== 'muteUsers',
              );
              v5Migrated = false;
              resolved.delete(v5Key);
              failed.add(v5Key);
              failed.add(entitiesV4Key);
              succeeded.delete(entitiesV4Key);
            }
          } catch (_v4Err) {
            failed.add(v4Prefix);
          }
        }
        let candidateState = normalizedV5State;
        let candidateEntities = normalizedV5State.entities;
        const candidateMute = normalizedV5State.muteUsers;
        if (candidateMute && Array.isArray(candidateMute.items)) {
          // A v4 entities key may exist without a pending marker. Read it
          // before deciding whether a primitive ID is safe to materialize.
          try {
            const entityRead = await getStoredStateV4(v4Config, ['entities']);
            knownV4Keys = entityRead.allKeys || knownV4Keys;
            recordV4Read(
              entityRead.failedKeys,
              entityRead.succeededKeys,
              [],
            );
            candidateEntities = mergeEntities(
              entityRead.state && entityRead.state.entities,
              candidateEntities,
            );
          } catch (_entityErr) {
            failed.add(entitiesV4Key);
          }
        }
        const normalizedMute = normalizeMuteUsersSlice(
          candidateMute,
          candidateEntities,
        );
        if (normalizedMute.unresolved) {
          candidateState = { ...normalizedV5State };
          delete candidateState.muteUsers;
          initialV5Written = v5SliceKeys.filter((key) => key !== 'muteUsers');
          v5Migrated = false;
          resolved.delete(v5Key);
          failed.add(v5Key);
          if (
            Array.isArray(knownV4Keys) &&
            knownV4Keys.includes(entitiesV4Key)
          ) {
            failed.add(entitiesV4Key);
            succeeded.delete(entitiesV4Key);
          }
        } else if (normalizedMute.slice) {
          candidateState = {
            ...normalizedV5State,
            muteUsers: normalizedMute.slice,
            ...(candidateEntities ? { entities: candidateEntities } : {}),
          };
        }
        return finish('asyncstorage_v5', candidateState);
      }
    } catch (_err) {
      // Fall back to v4 AsyncStorage migration when v5 key is unreadable.
      failed.add(v5Key);
    }

    try {
      const { state: rawV4State, failedKeys, succeededKeys, allKeys } =
        await getStoredStateV4(v4Config);
      knownV4Keys = allKeys || null;
      recordV4Read(failedKeys, succeededKeys, previousPending.filter(isV4Key));
      const filteredV4 = filterOrphanV4HistorySlices(
        rawV4State,
        rawV4State && rawV4State.entities,
      );
      const v4State = filteredV4.state;
      if (Object.keys(filteredV4.newlyWritten).length) {
        initialV4HistoryWritten = filteredV4.newlyWritten;
      }
      if (hasRestorableState(v4State)) {
        const normalizedMute = normalizeMuteUsersSlice(
          v4State.muteUsers,
          v4State.entities,
        );
        if (normalizedMute.unresolved) {
          const retainedV4State = { ...v4State };
          delete retainedV4State.muteUsers;
          failed.add(`${v4Prefix}muteUsers`);
          succeeded.delete(`${v4Prefix}muteUsers`);
          if (
            Object.prototype.hasOwnProperty.call(v4State, 'entities') ||
            !Array.isArray(knownV4Keys) ||
            knownV4Keys.includes(entitiesV4Key)
          ) {
            failed.add(entitiesV4Key);
            succeeded.delete(entitiesV4Key);
          }
          return finish('asyncstorage_v4', retainedV4State);
        }
        const normalizedV4State = normalizedMute.slice
          ? { ...v4State, muteUsers: normalizedMute.slice }
          : v4State;
        return finish('asyncstorage_v4', normalizedV4State);
      }
    } catch (_err) {
      // Listing legacy keys failed: every v4 key stays pending.
      failed.add(v4Prefix);
    }

    if (brokenFileError) {
      // Not a first start: the user decides whether the file is given up.
      throw brokenFileError;
    }
    return finish('empty', undefined);
  };
}
