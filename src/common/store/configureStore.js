import { eventMiddleware, reporter } from '../helpers/pxviewEvents';
import { Alert, AppState } from 'react-native';
import { createStore, applyMiddleware, compose } from 'redux';
import createSagaMiddleware from 'redux-saga';
import { createNetworkMiddleware } from 'react-native-offline';
import invariant from 'redux-immutable-state-invariant';
import {
  persistStore,
  persistReducer,
  createTransform,
  createMigrate,
  getStoredState,
  PAUSE,
  PERSIST,
  REHYDRATE,
} from 'redux-persist';
import autoMergeLevel2 from 'redux-persist/lib/stateReconciler/autoMergeLevel2';
import getStoredStateMigrateV4 from 'redux-persist/lib/integration/getStoredStateMigrateV4';
import applyAppStateListener from './appStateEnhancer';
import createSafeFileStorage from './safeFileStorage';
import FileSystemStorage from 'redux-persist-filesystem-storage';
import AsyncStorage from '@react-native-async-storage/async-storage';
import RNFetchBlob from 'react-native-blob-util';
import i18n from '../helpers/i18n';
import rootReducer from '../reducers';
import { withSavedFlags } from '../reducers/entities';
import rootSaga from '../sagas';
import getStoredStateMigrateToFileSystemStorage, {
  applyMigrationBaselinePatch,
  MigrationBaselineReadError,
  isConfirmedLegacyKey,
  isPendingLegacyKey,
  readConfirmedLegacyKeys,
  writeConfirmedLegacyKeys,
  writeMigrationBaseline,
  writePendingLegacyKeys,
} from './getStoredStateMigrateToFileSystemStorage';
import { SCREENS } from '../constants';

// Nothing that is still there after a restart refers to the rest (comments,
// user previews, user profiles, trending tags, open requests): the lists that
// do are loaded again. The emptied types stay, as in the initial state.
const PERSISTED_ENTITY_TYPES = ['illusts', 'novels', 'users'];

const emptyOtherEntityTypes = (entities) => {
  if (!entities || typeof entities !== 'object') {
    return entities;
  }
  return Object.keys(entities).reduce((prev, type) => {
    prev[type] = PERSISTED_ENTITY_TYPES.includes(type) ? entities[type] : {};
    return prev;
  }, {});
};

const myTransform = createTransform(
  (inboundState, key, fullState) => {
    switch (key) {
      case 'entities': {
        const {
          browsingHistoryIllusts,
          browsingHistoryNovels,
          muteUsers,
        } = fullState;
        // An open request may never reach Pixiv when the app is closed now.
        const entities = withSavedFlags(fullState.entities);
        const selectedUsersEntities = {};
        const selectedIllustsEntities = browsingHistoryIllusts.items
          .filter((id) => entities.illusts[id])
          .reduce((prev, id) => {
            prev[id] = entities.illusts[id];
            const userId = entities.illusts[id].user;
            selectedUsersEntities[userId] = entities.users[userId];
            return prev;
          }, {});
        const selectedNovelsEntities = browsingHistoryNovels.items
          .filter((id) => entities.novels[id])
          .reduce((prev, id) => {
            prev[id] = entities.novels[id];
            const userId = entities.novels[id].user;
            selectedUsersEntities[userId] = entities.users[userId];
            return prev;
          }, {});
        const selectedUsersEntities2 = muteUsers.items
          .filter((m) => entities.users[m.id])
          .reduce((prev, m) => {
            prev[m.id] = entities.users[m.id];
            return prev;
          }, {});
        const finalSelectedUsersEntities = {
          ...selectedUsersEntities,
          ...selectedUsersEntities2,
        };
        return {
          ...emptyOtherEntityTypes(inboundState),
          illusts: selectedIllustsEntities,
          novels: selectedNovelsEntities,
          users: finalSelectedUsersEntities,
        };
      }
      case 'browsingHistoryIllusts': {
        const { entities, browsingHistoryIllusts } = fullState;
        return {
          ...inboundState,
          items: browsingHistoryIllusts.items.filter(
            (id) =>
              entities.illusts[id] &&
              entities.illusts[id].user &&
              entities.users[entities.illusts[id].user],
          ),
        };
      }
      case 'browsingHistoryNovels': {
        const { entities, browsingHistoryNovels } = fullState;
        return {
          ...inboundState,
          items: browsingHistoryNovels.items.filter(
            (id) =>
              entities.novels[id] &&
              entities.novels[id].user &&
              entities.users[entities.novels[id].user],
          ),
        };
      }
      default:
        return inboundState;
    }
  },
  (outboundState, key, fullState) => {
    switch (key) {
      case 'entities':
        // Also when reading, so that files of older versions shrink and the
        // migration finds the same entities in the store and in the file.
        return emptyOtherEntityTypes(outboundState);
      case 'browsingHistoryIllusts': {
        try {
          const entities = JSON.parse(fullState.entities);
          const browsingHistoryIllusts = outboundState;
          return {
            ...outboundState,
            items: browsingHistoryIllusts.items.filter(
              (id) =>
                entities.illusts[id]?.user &&
                entities.users[entities.illusts[id]?.user],
            ),
          };
        } catch (err) {
          return outboundState;
        }
      }
      case 'browsingHistoryNovels': {
        try {
          const entities = JSON.parse(fullState.entities);
          const browsingHistoryNovels = outboundState;
          return {
            ...outboundState,
            items: browsingHistoryNovels.items.filter(
              (id) =>
                entities.novels[id]?.user &&
                entities.users[entities.novels[id]?.user],
            ),
          };
        } catch (err) {
          return outboundState;
        }
      }
      default:
        return outboundState;
    }
  },
  {
    whitelist: [
      'entities',
      'browsingHistoryIllusts',
      'browsingHistoryNovels',
      'muteUsers',
      'initialScreenSettings',
      'readingSettings',
      'trendingSearchSettings',
    ],
  },
);

// myTransform saves only the works and users that these slices refer to, and
// redux-persist looks at `entities` again only when it is another object.
const ENTITY_REFERRING_SLICES = [
  'browsingHistoryIllusts',
  'browsingHistoryNovels',
  'muteUsers',
];

const markEntitiesToSave = (previous, state) =>
  previous &&
  previous.entities === state.entities &&
  ENTITY_REFERRING_SLICES.some((key) => previous[key] !== state[key])
    ? { ...state, entities: { ...state.entities } }
    : state;

const removeAsyncStorageKeys = async (storage, keys) => {
  if (!keys || !keys.length) {
    return;
  }
  if (typeof storage.removeMany === 'function') {
    await storage.removeMany(keys);
    return;
  }
  if (typeof storage.multiRemove === 'function') {
    await storage.multiRemove(keys);
    return;
  }
  if (typeof storage.removeItem === 'function') {
    await Promise.all(keys.map((key) => storage.removeItem(key)));
  }
};

const getAllLegacyKeys = async (storage) => {
  if (!storage || typeof storage.getAllKeys !== 'function') {
    return [];
  }
  const keys = await new Promise((resolve, reject) => {
    let settled = false;
    const done = (err, result) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(result || []);
    };
    const maybePromise =
      storage.getAllKeys.length > 0
        ? storage.getAllKeys(done)
        : storage.getAllKeys();
    if (maybePromise && typeof maybePromise.then === 'function') {
      maybePromise.then(
        (res) => done(null, res),
        (err) => done(err),
      );
    } else if (storage.getAllKeys.length === 0) {
      done(null, maybePromise);
    }
  });
  return Array.isArray(keys) ? keys : [];
};

// What the app would write to file storage after rehydrating `state`, built
// from the real pipeline instead of a hand-written model of it: version
// migrations, REHYDRATE through the real reducers and state reconciler (so
// fields a reducer resets on REHYDRATE, e.g. auth.rehydrated, come out as
// they really persist), then the whitelist, inbound transforms, JSON
// serialization and outbound transforms, as persistStore/getStoredState do.
const toPersistedRecord = async (config, state) => {
  const { _persist, ...inbound } = state || {};
  const migrated =
    typeof config.migrate === 'function'
      ? await config.migrate(inbound, config.version)
      : inbound;
  const { _persist: _ignored, ...slices } = migrated || {};
  const initial = rootReducer(undefined, { type: '@@INIT' });
  const reduced = rootReducer(initial, {
    type: REHYDRATE,
    key: config.key,
    payload: slices,
  });
  const rehydrated = config.stateReconciler
    ? config.stateReconciler(slices, initial, reduced, { debug: false })
    : reduced;
  const transforms = config.transforms || [];
  const raw = {};
  (config.whitelist || Object.keys(rehydrated)).forEach((key) => {
    if (rehydrated[key] === undefined) {
      return;
    }
    raw[key] = JSON.stringify(
      transforms.reduce(
        (sub, transformer) => transformer.in(sub, key, rehydrated),
        rehydrated[key],
      ),
    );
  });
  return raw;
};

const toPersistedForm = async (config, state) => {
  const raw = await toPersistedRecord(config, state);
  const transforms = config.transforms || [];
  const persisted = {};
  Object.keys(raw).forEach((key) => {
    persisted[key] = transforms.reduceRight(
      (sub, transformer) => transformer.out(sub, key, raw),
      JSON.parse(raw[key]),
    );
  });
  return persisted;
};

const EMPTY_VERIFICATION = {
  allVerified: false,
  verifiedSliceKeys: new Set(),
};

const verifyPersistedRoot = async (
  fileStorage,
  persistConfig,
  migrationResult,
  expectedState,
) => {
  if (
    !migrationResult ||
    (migrationResult.source !== 'filesystem' &&
      migrationResult.source !== 'asyncstorage_v5' &&
      migrationResult.source !== 'asyncstorage_v4')
  ) {
    return EMPTY_VERIFICATION;
  }

  const rawRoot = await fileStorage.getItem(`persist:${persistConfig.key}`);
  if (typeof rawRoot !== 'string' || !rawRoot) {
    return EMPTY_VERIFICATION;
  }
  const parsedRaw = JSON.parse(rawRoot);
  if (!parsedRaw || typeof parsedRaw !== 'object' || !parsedRaw._persist) {
    return EMPTY_VERIFICATION;
  }

  const readBackState = await getStoredState({
    key: persistConfig.key,
    storage: fileStorage,
    transforms: persistConfig.transforms,
    debug: persistConfig.debug,
  });
  if (!readBackState || typeof readBackState !== 'object' || !readBackState._persist) {
    return EMPTY_VERIFICATION;
  }

  const whitelistSet = new Set(persistConfig.whitelist || []);
  const sourceState = migrationResult.state || {};
  const keysToVerify = Object.keys(sourceState).filter(
    (k) => k !== '_persist' && whitelistSet.has(k) && sourceState[k] !== undefined,
  );
  if (keysToVerify.length === 0) {
    return EMPTY_VERIFICATION;
  }

  const verifiedSliceKeys = new Set();
  let allVerified = true;
  const entitiesPending = isPendingLegacyKey(
    'reduxPersist:entities',
    migrationResult.pendingKeys,
  );

  for (let i = 0; i < keysToVerify.length; i += 1) {
    const key = keysToVerify[i];
    if (expectedState && expectedState[key] === undefined) {
      verifiedSliceKeys.add(key);
      continue;
    }
    if (!Object.prototype.hasOwnProperty.call(parsedRaw, key)) {
      allVerified = false;
      continue;
    }
    if (readBackState[key] === undefined) {
      allVerified = false;
      continue;
    }
    if (key === 'auth') {
      const expectedUid = expectedState?.auth?.user?.id ?? null;
      const readUid = readBackState.auth?.user?.id ?? null;
      if (expectedUid !== readUid) {
        allVerified = false;
        continue;
      }
    } else if (
      expectedState &&
      JSON.stringify(readBackState[key]) !== JSON.stringify(expectedState[key])
    ) {
      allVerified = false;
      continue;
    }
    if (key === 'muteUsers' && entitiesPending) {
      const rawItems = Array.isArray(sourceState.muteUsers?.items)
        ? sourceState.muteUsers.items
        : [];
      const persistedIds = new Set(
        (Array.isArray(readBackState.muteUsers?.items)
          ? readBackState.muteUsers.items
          : []
        )
          .map((item) =>
            item && typeof item === 'object' ? item.id : item,
          )
          .filter((id) => id != null)
          .map((id) => String(id)),
      );
      const droppedUnresolvedId = rawItems.some((item) => {
        if (item == null || typeof item === 'object') {
          return false;
        }
        return !persistedIds.has(String(item));
      });
      if (droppedUnresolvedId) {
        allVerified = false;
        continue;
      }
    }
    verifiedSliceKeys.add(key);
  }

  return { allVerified, verifiedSliceKeys };
};

const isLegacyKeyVerified = (
  key,
  verification,
  persistConfig,
  migrationResult,
  v4Prefix = 'reduxPersist:',
) => {
  if (!verification) {
    return false;
  }
  if (verification.allVerified) {
    return true;
  }
  if (typeof key === 'string' && key.indexOf(v4Prefix) === 0) {
    return verification.verifiedSliceKeys.has(key.slice(v4Prefix.length));
  }
  if (key === `persist:${persistConfig.key}`) {
    const whitelistSet = new Set(persistConfig.whitelist || []);
    const sourceState = (migrationResult && migrationResult.state) || {};
    const v5Keys = (
      (migrationResult && migrationResult.v5SliceKeys) ||
      []
    ).filter(
      (sliceKey) =>
        sliceKey !== '_persist' &&
        whitelistSet.has(sliceKey) &&
        sourceState[sliceKey] !== undefined,
    );
    return (
      v5Keys.length > 0 &&
      v5Keys.every((sliceKey) => verification.verifiedSliceKeys.has(sliceKey))
    );
  }
  return false;
};

const filterVerifiedBaselinePatch = (patch, verification) => {
  if (!patch || !verification) {
    return null;
  }
  if (verification.allVerified) {
    return patch;
  }
  const slices = {};
  Object.keys(patch.slices || {}).forEach((key) => {
    if (verification.verifiedSliceKeys.has(key)) {
      slices[key] = patch.slices[key];
    }
  });
  const v5Keys = (patch.v5Keys || []).filter((key) =>
    verification.verifiedSliceKeys.has(key),
  );
  const v5Written = (patch.v5Written || []).filter((key) =>
    verification.verifiedSliceKeys.has(key),
  );
  const v4HistoryWritten = {};
  Object.keys(patch.v4HistoryWritten || {}).forEach((key) => {
    if (verification.verifiedSliceKeys.has(key)) {
      v4HistoryWritten[key] = patch.v4HistoryWritten[key];
    }
  });
  if (
    !Object.keys(slices).length &&
    !v5Keys.length &&
    !v5Written.length &&
    !Object.keys(v4HistoryWritten).length
  ) {
    return null;
  }
  return { slices, v5Keys, v5Written, v4HistoryWritten };
};

// Makes redux-persist save the whole state although nothing changed.
const SAVE_STATE = 'SAVE_STATE';

// React Native on Android never shows an alert that it got in the background.
const showAlert = (...args) => {
  if (AppState.currentState !== 'background') {
    Alert.alert(...args);
    return;
  }
  const subscription = AppState.addEventListener('change', (nextAppState) => {
    if (nextAppState === 'active') {
      subscription.remove();
      Alert.alert(...args);
    }
  });
};

export default function configureStore(options = {}) {
  const legacyStorage = options.legacyStorage || AsyncStorage;
  const fileSystem = options.fileSystem || RNFetchBlob.fs;
  const safeStorage = createSafeFileStorage(
    options.fileStorage || FileSystemStorage,
    fileSystem,
  );
  const runSagas = options.runSagas !== false;

  // When the saved state could not be loaded, redux-persist goes on with the
  // defaults and would save them over it. The file stays as it is instead,
  // for the next start.
  let isSavingPaused = false;
  // A retry may have added previously unavailable history. Until its receipt
  // is durable, any user edit is memory-only, never an ordinary root write.
  let isCommittingMigration = false;
  let startupReadSettled = false;
  let onStartupReadSettled = () => {};
  // Redux PAUSE does not stop a migration that resumes after its timeout.
  const whileSaving = (mutate) => (...args) =>
    isSavingPaused
      ? Promise.reject(new Error('Persistence paused'))
      : mutate(...args);
  const fileStorage = {
    ...safeStorage,
    setItem: whileSaving((key, ...args) =>
      isCommittingMigration && key === 'persist:root'
        ? Promise.reject(new Error('Migration receipt not committed'))
        : safeStorage.setItem(key, ...args),
    ),
    removeItem: whileSaving((key, ...args) =>
      isCommittingMigration && key === 'persist:root'
        ? Promise.reject(new Error('Migration receipt not committed'))
        : safeStorage.removeItem(key, ...args),
    ),
  };
  const pauseSavingAfterFailedLoad = () => (next) => (action) => {
    // An unrelated request to resume persistence must not bypass the gate.
    if (action.type === PERSIST && isCommittingMigration) return action;
    if (action.type === REHYDRATE && action.err) {
      isSavingPaused = true;
      next({ type: PAUSE });
    }
    return next(action);
  };

  let enhancer;
  const sagaMiddleware = createSagaMiddleware();
  const networkMiddleware = createNetworkMiddleware();
  if (process.env.NODE_ENV !== 'production') {
    const composeEnhancers =
      // eslint-disable-next-line no-underscore-dangle
      window.__REDUX_DEVTOOLS_EXTENSION_COMPOSE__ || compose;
    enhancer = composeEnhancers(
      applyAppStateListener(),
      applyMiddleware(pauseSavingAfterFailedLoad, invariant(), networkMiddleware, eventMiddleware(reporter), sagaMiddleware),
      // devTools(),
    );
  } else {
    enhancer = compose(
      applyAppStateListener(),
      applyMiddleware(pauseSavingAfterFailedLoad, networkMiddleware, eventMiddleware(reporter), sagaMiddleware),
    );
  }

  const v4Config = {
    whitelist: [
      'searchHistory',
      'browsingHistoryIllusts',
      'browsingHistoryNovels',
      'highlightTags',
      'muteTags',
      'muteUsers',
      'saveImageSettings',
      'initialScreenSettings',
      'novelSettings',
      'novelRankingSettings',
      'entities',
      'auth',
      'i18n',
    ],
    storage: legacyStorage,
    transforms: [myTransform],
  };

  const v5Config = {
    key: 'root',
    stateReconciler: autoMergeLevel2,
    whitelist: [
      'searchHistory',
      'browsingHistoryIllusts',
      'browsingHistoryNovels',
      'highlightTags',
      'muteTags',
      'muteUsers',
      'saveImageSettings',
      'initialScreenSettings',
      'novelSettings',
      'novelRankingSettings',
      'entities',
      'auth',
      'i18n',
      'theme',
      'readingSettings',
      'trendingSearchSettings',
    ],
    storage: legacyStorage,
    transforms: [myTransform],
    getStoredState: getStoredStateMigrateV4(v4Config),
  };

  // Only the state this app saved is ours to remove. The v5 list has every
  // slice of the v4 list and those added later, like the theme.
  const legacyStateKeys = new Set([
    `persist:${v5Config.key}`,
    ...v5Config.whitelist.map((slice) => `reduxPersist:${slice}`),
  ]);
  const findLegacyPersistedKeys = (keys) =>
    keys.filter((key) => legacyStateKeys.has(key));

  const migirationToAppV4 = {
    0: (state) => {
      return state;
    },
    1: (state) => {
      if (!state || typeof state !== 'object') {
        return state;
      }
      const { entities, muteUsers, initialScreenSettings } = state;
      const usersMap = (entities && entities.users) || {};
      const muteItems = Array.isArray(muteUsers?.items) ? muteUsers.items : [];
      // migrate from array of id to array of object
      const items = muteItems
        .map((idOrUser) => {
          if (idOrUser && typeof idOrUser === 'object') {
            if (
              typeof idOrUser.id === 'string' &&
              idOrUser.id.trim().length > 0
            ) {
              return idOrUser;
            }
            if (
              typeof idOrUser.id === 'number' &&
              Number.isFinite(idOrUser.id)
            ) {
              return idOrUser;
            }
            return null;
          }
          const user = Object.prototype.hasOwnProperty.call(usersMap, idOrUser)
            ? usersMap[idOrUser]
            : null;
          if (
            user &&
            ((typeof user.id === 'string' && user.id.trim().length > 0) ||
              (typeof user.id === 'number' && Number.isFinite(user.id))) &&
            String(user.id).trim() === String(idOrUser).trim()
          ) {
            return {
              id: user.id,
              name: user.name,
              profile_image_urls: user.profile_image_urls,
            };
          }
          return null;
        })
        .filter((item) => item);
      const nextRouteName =
        initialScreenSettings?.routeName === SCREENS.Ranking
          ? SCREENS.RankingPreview
          : initialScreenSettings?.routeName;
      return {
        ...state,
        muteUsers: {
          items,
        },
        ...(initialScreenSettings
          ? {
              initialScreenSettings: {
                ...initialScreenSettings,
                routeName: nextRouteName,
              },
            }
          : {}),
      };
    },
  };

  let migrationResult = { source: 'empty', state: undefined };

  const trackStartupRead = (read) => async (config) => {
    try {
      return await read(config);
    } finally {
      startupReadSettled = true;
      onStartupReadSettled();
    }
  };
  const persistConfig = {
    key: 'root',
    // The loader is shown until then. After it nothing is saved in this
    // session, so a slow device gets plenty of time.
    // https://github.com/rt2zz/redux-persist/issues/717
    timeout: 60000,
    stateReconciler: autoMergeLevel2,
    version: 1,
    whitelist: [
      'searchHistory',
      'browsingHistoryIllusts',
      'browsingHistoryNovels',
      'highlightTags',
      'muteSettings',
      'muteTags',
      'muteUsers',
      'saveImageSettings',
      'initialScreenSettings',
      'novelSettings',
      'novelRankingSettings',
      'likeButtonSettings',
      'readingSettings',
      'trendingSearchSettings',
      'readingProgress',
      'bookmarkLibrary',
      'followingInsights',
      'aiSettings',
      'classifications',
      'bookmarkRules',
      'entities',
      'auth',
      'i18n',
      'theme',
    ],
    storage: fileStorage,
    // fileStorage does this itself, only when it really writes the file. The
    // stored format is the default one.
    serialize: false,
    transforms: [myTransform],
    getStoredState: trackStartupRead(
      getStoredStateMigrateToFileSystemStorage(
        v5Config,
        v4Config,
        {
          fileSystem,
          toPersistedForm: (state) => toPersistedForm(persistConfig, state),
          onResult: (result) => {
            migrationResult = result || { source: 'empty', state: undefined };
            if (migrationResult.baselineUnavailable) {
              // Reuse the existing read-only fence before REHYDRATE can save.
              isSavingPaused = true;
              store.dispatch({ type: PAUSE });
            } else if (!isSavingPaused && migrationResult.baselinePatch) {
              const patch = migrationResult.baselinePatch;
              // A scalar-only retry has its existing default/baseline
              // comparison fallback. Retained collections need a durable
              // replay receipt before the user may save a clear or removal.
              if ((patch.v5Written || []).length ||
                Object.keys(patch.v4HistoryWritten || {}).length) {
                isCommittingMigration = true;
                store.dispatch({ type: PAUSE });
              }
            }
          },
        },
      ),
    ),
    migrate: createMigrate(migirationToAppV4, {
      debug: process.env.NODE_ENV !== 'production',
    }),
    debug: process.env.NODE_ENV !== 'production',
  };
  const persistedReducer = persistReducer(persistConfig, (state, action) =>
    action.type === SAVE_STATE
      ? { ...state }
      : markEntitiesToSave(state, rootReducer(state, action)),
  );
  const store = createStore(persistedReducer, undefined, enhancer);
  if (runSagas) {
    sagaMiddleware.run(rootSaga);
  }

  // The state of this session, with a login made in it, takes the place of
  // everything the next start would load. That includes what an older version
  // left in AsyncStorage: a reset must not bring back an old login. The file
  // goes last, so that a reset that was interrupted is offered again.
  const resetSavedState = async () => {
    if (!isSavingPaused) {
      return;
    }
    // A timeout does not cancel the native read. Nothing may be deleted
    // while that load still owns the storage queue. The next start may be as
    // slow, so the reset is offered again as soon as it can be done.
    if (!startupReadSettled) {
      onStartupReadSettled = showLoadError;
      showAlert(i18n.savedStateReset, i18n.savedStateResetError);
      return;
    }
    if (migrationResult.baselineUnavailable) {
      showLoadError();
      return;
    }
    isSavingPaused = false;
    const stateKey = `persist:${persistConfig.key}`;
    try {
      await removeAsyncStorageKeys(
        legacyStorage,
        findLegacyPersistedKeys(await getAllLegacyKeys(legacyStorage)),
      );
      await fileStorage.removeItem(stateKey);
      // This only ends the pause. After persistor.persist(), redux-persist
      // would wait for another load and report after `timeout` that it failed,
      // which pauses saving again.
      store.dispatch({ type: PERSIST, register() {}, rehydrate() {} });
      store.dispatch({ type: SAVE_STATE });
      await persistor.flush();
      // redux-persist does not tell when a write failed.
      if (!(await fileStorage.getItem(stateKey))) {
        throw new Error('the state was not saved');
      }
    } catch (_err) {
      isSavingPaused = true;
      persistor.pause();
      showAlert(i18n.savedStateReset, i18n.savedStateResetError);
    }
  };

  // The buttons change places, so that a double tap on the first one does not
  // confirm the reset.
  const showLoadError = () =>
    showAlert(
      i18n.savedStateLoadError,
      i18n.savedStateLoadErrorInfo,
      migrationResult.baselineUnavailable
        ? [{ text: i18n.ok }]
        : [
            {
              text: i18n.savedStateReset,
              style: 'destructive',
              onPress: () =>
                showAlert(i18n.savedStateReset, i18n.savedStateResetConfirm, [
                  { text: i18n.cancel, style: 'cancel' },
                  {
                    text: i18n.savedStateReset,
                    style: 'destructive',
                    onPress: resetSavedState,
                  },
                ]),
            },
            { text: i18n.ok },
          ],
    );

  let resolveLegacyCleanup;
  const legacyCleanupPromise = new Promise((resolve) => {
    resolveLegacyCleanup = resolve;
  });

  const verifyAndClearLegacyStorage = async () => {
    const committing = isCommittingMigration;
    let receiptCommitted = false;
    try {
      if (isSavingPaused) {
        showLoadError();
        return false;
      }
      const pendingKeys = migrationResult.pendingKeys || [];
      const markerKeys = migrationResult.markerKeys || [];
      const migratedKeys = migrationResult.migratedKeys || [];
      const allKeys = await getAllLegacyKeys(legacyStorage);
      const allLegacyKeys = findLegacyPersistedKeys(allKeys);

      let persistedConfirmed = null;
      if (
        allLegacyKeys.length ||
        migratedKeys.length ||
        pendingKeys.length
      ) {
        try {
          persistedConfirmed = await readConfirmedLegacyKeys(fileStorage);
        } catch (_err) {
          persistedConfirmed = null;
        }
      }

      let confirmedKeys = persistedConfirmed ? [...persistedConfirmed] : [];
      const hasCandidateDeletes = allLegacyKeys.some(
        (key) =>
          !isPendingLegacyKey(key, pendingKeys) &&
          isConfirmedLegacyKey(key, confirmedKeys),
      );
      const canVerifyRoot =
        migrationResult.source === 'filesystem' ||
        migrationResult.source === 'asyncstorage_v5' ||
        migrationResult.source === 'asyncstorage_v4';

      const baselinePatch = migrationResult.baselinePatch || null;
      const needsVerify =
        migratedKeys.length ||
        pendingKeys.length ||
        hasCandidateDeletes ||
        baselinePatch;
      const expectedState = needsVerify ? store.getState() : null;
      let verification = EMPTY_VERIFICATION;
      if (canVerifyRoot && needsVerify) {
        if (committing) {
          if (migrationResult.cleanupBlocked) return false;
          // Build from the verified incoming migration, not mutable Redux
          // state: even a synchronous subscriber may have cleared history.
          const raw = await toPersistedRecord(persistConfig, migrationResult.state);
          const written = baselinePatch.v4HistoryWritten || {};
          const allIdsPresent = Object.keys(written).every((slice) => {
            const items = JSON.parse(raw[slice] || '{}').items || [];
            return written[slice].every((id) => items.some((item) => String(item) === String(id)));
          });
          if (!allIdsPresent) return false;
          raw._persist = JSON.stringify({
            version: persistConfig.version,
            rehydrated: true,
          });
          const text = JSON.stringify(raw);
          const key = `persist:${persistConfig.key}`;
          // This one immutable migration snapshot bypasses the ordinary root
          // gate. A string write is not automatically retried by safeStorage.
          await safeStorage.setItem(key, text);
          if ((await safeStorage.getItem(key)) !== text) return false;
        } else {
          await persistor.flush();
        }
        verification = await verifyPersistedRoot(
          fileStorage,
          persistConfig,
          migrationResult,
          committing ? await toPersistedForm(persistConfig, migrationResult.state) : expectedState,
        );
        const verifiedBaselinePatch = filterVerifiedBaselinePatch(
          baselinePatch,
          verification,
        );
        // Only replay-sensitive receipts fence normal saves. Other slices
        // may remain unverified and be retried under the existing rules.
        if (committing && (
          !verifiedBaselinePatch ||
          JSON.stringify(verifiedBaselinePatch.v5Written) !==
            JSON.stringify(baselinePatch.v5Written) ||
          JSON.stringify(verifiedBaselinePatch.v4HistoryWritten) !==
            JSON.stringify(baselinePatch.v4HistoryWritten)
        )) {
          return false;
        }
        if (verifiedBaselinePatch) {
          try {
            await applyMigrationBaselinePatch(
              fileStorage,
              verifiedBaselinePatch,
            );
            receiptCommitted = true;
          } catch (err) {
            if (committing) {
              // The root was saved but the new replay receipt was not verified.
              return false;
            }
            if (err instanceof MigrationBaselineReadError) {
              // An unreadable receipt must never authorize legacy cleanup.
              migrationResult.baselineUnavailable = true;
              isSavingPaused = true;
              store.dispatch({ type: PAUSE });
              showLoadError();
              return false;
            }
            // Preserve the original scalar-only write-failure fallback. A
            // local scalar edit is compared to the defaults on a future boot.
          }
        }
        const verifiedMigratedKeys = migratedKeys.filter((key) =>
          isLegacyKeyVerified(
            key,
            verification,
            persistConfig,
            migrationResult,
          ),
        );
        if (verifiedMigratedKeys.length) {
          const nextConfirmed = Array.from(
            new Set([...confirmedKeys, ...verifiedMigratedKeys]),
          ).sort();
          try {
            await writeConfirmedLegacyKeys(fileStorage, nextConfirmed);
            confirmedKeys = nextConfirmed;
          } catch (_err) {
            // Keep only previously persisted confirmations when receipt write fails.
          }
        }
      }

      if (!committing && pendingKeys.length && !migrationResult.cleanupBlocked && expectedState) {
        try {
          await persistor.flush();
        } catch (_err) {
          // Best-effort flush so subsequent launches can retry from file storage.
        }
      }

      if (migrationResult.cleanupBlocked) {
        return false;
      }

      // Only delete legacy keys that are not pending and are backed by a
      // persisted migration receipt confirming they entered file storage.
      const candidateLegacyKeys = allLegacyKeys.filter(
        (key) =>
          !isPendingLegacyKey(key, pendingKeys) &&
          isConfirmedLegacyKey(key, confirmedKeys),
      );
      const legacyKeys = canVerifyRoot
        ? candidateLegacyKeys.filter((key) =>
            isLegacyKeyVerified(
              key,
              verification,
              persistConfig,
              migrationResult,
            ),
          )
        : [];
      let removed = false;
      if (candidateLegacyKeys.length && !legacyKeys.length) {
        return false;
      }
      if (legacyKeys.length) {
        await removeAsyncStorageKeys(legacyStorage, legacyKeys);
        removed = true;
      }
      const remainingLegacyKeys = allLegacyKeys.filter(
        (key) => legacyKeys.indexOf(key) === -1,
      );
      const remainingLegacySet = new Set(remainingLegacyKeys);
      const keepMarkerKey = (markerKey) =>
        markerKey.endsWith(':')
          ? remainingLegacyKeys.some(
              (lk) =>
                lk.indexOf(markerKey) === 0 &&
                !isPendingLegacyKey(lk, pendingKeys),
            )
          : remainingLegacySet.has(markerKey);
      const nextPendingMarker = Array.from(
        new Set([...pendingKeys, ...markerKeys.filter(keepMarkerKey)]),
      ).sort();
      // Shrink the pending record only after the retried keys are deleted.
      if (
        markerKeys.length &&
        JSON.stringify(markerKeys) !== JSON.stringify(nextPendingMarker)
      ) {
        await writePendingLegacyKeys(fileStorage, nextPendingMarker);
      }
      const remainingLegacyCount = remainingLegacyKeys.length;
      if (pendingKeys.length === 0 && remainingLegacyCount === 0) {
        if (confirmedKeys.length) {
          await writeConfirmedLegacyKeys(fileStorage, []);
        }
        if (migratedKeys.length || markerKeys.length || confirmedKeys.length) {
          await writeMigrationBaseline(fileStorage, null);
        }
      }
      return removed;
    } catch (_e) {
      return false;
    } finally {
      if (committing) {
        isCommittingMigration = false;
        if (receiptCommitted && !isSavingPaused) {
          // The receipt now covers the saved migration. Replay the actual
          // current store, including any edits made while it was held.
          store.dispatch({ type: PERSIST, register() {}, rehydrate() {} });
          store.dispatch({ type: SAVE_STATE });
          try {
            await persistor.flush();
          } catch (_err) {
            // Ordinary save failures retain the last complete root.
          }
        } else if (!isSavingPaused) {
          migrationResult.baselineUnavailable = true;
          isSavingPaused = true;
          store.dispatch({ type: PAUSE });
          showLoadError();
        }
      }
      resolveLegacyCleanup(true);
    }
  };

  const persistor = persistStore(store, undefined, verifyAndClearLegacyStorage);
  persistor.legacyCleanupPromise = legacyCleanupPromise;
  // redux-persist hands the state over at once, but fileStorage may hold it
  // back for a moment.
  const handOverState = persistor.flush;
  persistor.flush = async () => {
    const handedOver = handOverState();
    await fileStorage.flush();
    return handedOver;
  };
  // Android can kill the app any time after it left the screen, and runs no JS
  // timers until it comes back.
  AppState.addEventListener('change', (nextAppState) => {
    if (nextAppState !== 'active') {
      // After the listeners that follow, which can still change the state: the
      // novel reader saves the place on the page.
      Promise.resolve().then(() => persistor.flush());
    }
  });
  if (module.hot) {
    // eslint-disable-next-line global-require
    const nextRootReducer = require('../reducers');
    module.hot.accept(() => {
      store.replaceReducer(persistReducer(persistConfig, nextRootReducer));
    });
  }

  return { store, persistor };
}

