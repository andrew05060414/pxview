import { Platform } from 'react-native';

const TEMP_SUFFIX = '.tmp';
const STATE_WRITE_INTERVAL = 1000;
// One failed read often is a passing problem, such as too many open files.
const READ_RETRY_DELAYS = [100, 400];

const isCompleteJson = (text) => {
  if (typeof text !== 'string') {
    return false;
  }
  try {
    JSON.parse(text);
    return true;
  } catch (_err) {
    return false;
  }
};

// Unchanged slices reuse the text they had in the last saved file.
const serializeSlices = (slices, saved) => {
  const json = {};
  Object.keys(slices).forEach((name) => {
    json[name] =
      saved && saved.value[name] === slices[name]
        ? saved.json[name]
        : JSON.stringify(slices[name]);
  });
  return json;
};

const isSameJson = (a, b) => {
  if (typeof a === 'string' || typeof b === 'string') {
    return a === b;
  }
  const names = Object.keys(a);
  return (
    names.length === Object.keys(b).length &&
    names.every((name) => a[name] === b[name])
  );
};

// redux-persist can rehydrate defaults after a failed read or timeout. Those
// defaults are usable in memory but must never replace this session's disk data.
export function guardStartupStorage(storage, rootKey) {
  let pending = true;
  let blocked = false;
  const writable = (method) => (key, ...args) => {
    if (blocked || (pending && key === rootKey)) {
      return Promise.reject(new Error('Persistence paused until restart'));
    }
    return storage[method](key, ...args);
  };
  return {
    isBlocked: () => blocked,
    // Only the root REHYDRATE action can finish startup. A successful probe
    // or a late result after redux-persist's timeout cannot enable writes.
    finish(error) {
      if (pending) {
        blocked = blocked || Boolean(error);
        pending = false;
      }
    },
    storage: {
      ...storage,
      async getItem(key) {
        try {
          return await storage.getItem(key);
        } catch (err) {
          // The adapter returns null for verified absence; rejection is not absence.
          if (pending && key === rootKey) blocked = true;
          throw err;
        }
      },
      setItem: writable('setItem'),
      removeItem: writable('removeItem'),
    },
  };
}

// Wraps redux-persist-filesystem-storage so that a stored file is always
// complete, whenever the app is killed.
//
// - Reads, writes and removals of one key never overlap, and only the latest
//   value waits behind a running write. A caller is settled by the write that
//   covers its value, and rejected when that write failed.
// - A string is written at once. The redux-persist state (`serialize: false`
//   in its config) is an object of slices: it is turned into text and written
//   at most once per second, unless `flush` is called.
// - On Android a file is overwritten in place, so the text goes to a temporary
//   file that is then moved over the real one. That move deletes the real file
//   first, so for a moment the temporary file is the only copy: it stands in
//   for a real file that is missing or broken, and never for a complete one,
//   which may be newer. On iOS the library already replaces the file
//   atomically, and its move fails when the target exists.
export default function createSafeFileStorage(storage, fileSystem) {
  const replaceByMove = Platform.OS === 'android';
  const entries = new Map();

  const getEntry = (key) => {
    if (!entries.has(key)) {
      entries.set(key, {
        key,
        queue: Promise.resolve(),
        next: null,
        timer: null,
        lastWriteAt: 0,
        saved: null,
        isTempUnneeded: !replaceByMove,
      });
    }
    return entries.get(key);
  };

  // Same file as redux-persist-filesystem-storage uses for the key.
  const pathOf = (key) =>
    `${fileSystem.dirs.DocumentDir}/persistStore/${key.split(':').join('-')}`;

  const moveTempInPlace = (key) =>
    fileSystem.mv(pathOf(`${key}${TEMP_SUFFIX}`), pathOf(key));

  // Resolves with null only when there is no such file.
  const readText = async (key, retryDelays = READ_RETRY_DELAYS) => {
    try {
      const text = await storage.getItem(key);
      // On iOS a failed read resolves with an empty text.
      if (
        !replaceByMove &&
        text === '' &&
        (await fileSystem.stat(pathOf(key))).size > 0
      ) {
        throw new Error(`${key} could not be read`);
      }
      return text;
    } catch (err) {
      // Retry the transient too-many-open-files error. Other read failures
      // must reach the caller immediately so an unreadable copy is never
      // treated as missing or replaced by its temporary stand-in.
      const code = err && (err.code || err.message);
      const [delay, ...laterDelays] = retryDelays;
      if (code !== 'EMFILE' || delay === undefined) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
      return readText(key, laterDelays);
    }
  };

  // Without a callback the library resolves even when the write failed.
  const writeText = (key, text) =>
    new Promise((resolve, reject) => {
      Promise.resolve(
        storage.setItem(key, text, (err) => (err ? reject(err) : resolve())),
      ).then(resolve, reject);
    });

  const readStandIn = async (entry) => {
    if (entry.isTempUnneeded) {
      return null;
    }
    const tempKey = `${entry.key}${TEMP_SUFFIX}`;
    if (
      (await fileSystem.exists(pathOf(tempKey))) &&
      !isCompleteJson(await readText(entry.key))
    ) {
      const text = await readText(tempKey);
      if (isCompleteJson(text)) {
        return text;
      }
    }
    entry.isTempUnneeded = true;
    return null;
  };

  const replaceFile = async (entry, text) => {
    const { key } = entry;
    if (!replaceByMove) {
      await writeText(key, text);
      return;
    }
    // Do not write over the only complete copy.
    if ((await readStandIn(entry)) !== null) {
      await moveTempInPlace(key);
    }
    entry.isTempUnneeded = false;
    await writeText(`${key}${TEMP_SUFFIX}`, text);
    await moveTempInPlace(key);
    entry.isTempUnneeded = true;
  };

  const write = async (entry, value) => {
    const { saved } = entry;
    entry.lastWriteAt = Date.now();
    const json =
      typeof value === 'string' ? value : serializeSlices(value, saved);
    if (!saved || !isSameJson(saved.json, json)) {
      entry.saved = null;
      await replaceFile(
        entry,
        typeof json === 'string' ? json : JSON.stringify(json),
      );
    }
    entry.saved = { value, json };
  };

  const remove = async (entry) => {
    entry.saved = null;
    if (replaceByMove) {
      // First, or it could bring the removed value back.
      await storage.removeItem(`${entry.key}${TEMP_SUFFIX}`);
    }
    await storage.removeItem(entry.key);
  };

  const enqueue = (entry, task) => {
    const result = entry.queue.then(task);
    entry.queue = result.catch(() => {});
    return result;
  };

  const runNext = (entry) => {
    clearTimeout(entry.timer);
    entry.timer = null;
    return enqueue(entry, async () => {
      const { next } = entry;
      if (!next) {
        // An earlier turn in the queue already took the latest value.
        return;
      }
      entry.next = null;
      try {
        await next.run();
        next.waiting.forEach(({ resolve }) => resolve());
      } catch (err) {
        next.waiting.forEach(({ reject }) => reject(err));
      }
    });
  };

  const replaceNext = (entry, run, delay) =>
    new Promise((resolve, reject) => {
      const waiting = entry.next ? entry.next.waiting : [];
      entry.next = { run, waiting: [...waiting, { resolve, reject }] };
      if (delay <= 0) {
        runNext(entry);
      } else if (!entry.timer) {
        entry.timer = setTimeout(() => runNext(entry), delay);
      }
    });

  const setItem = (key, value) => {
    const entry = getEntry(key);
    if (typeof value === 'string') {
      return replaceNext(entry, () => write(entry, value), 0);
    }
    // redux-persist keeps changing the object it hands over.
    const slices = { ...value };
    return replaceNext(
      entry,
      () => write(entry, slices),
      // The upper limit is for a device clock that was set back.
      Math.min(
        entry.lastWriteAt + STATE_WRITE_INTERVAL - Date.now(),
        STATE_WRITE_INTERVAL,
      ),
    );
  };

  const removeItem = (key) => {
    const entry = getEntry(key);
    return replaceNext(entry, () => remove(entry), 0);
  };

  // Always reads the file, so callers can check what was really stored.
  const getItem = (key) => {
    const entry = getEntry(key);
    if (entry.next) {
      runNext(entry);
    }
    return enqueue(entry, async () => {
      const standIn = await readStandIn(entry);
      const text = standIn === null ? await readText(key) : standIn;
      if (entry.saved && entry.saved.json !== text) {
        entry.saved = null;
      }
      return text;
    });
  };

  // Resolves when everything handed over so far is on disk, or its write
  // failed, which only the caller of `setItem` is told.
  const flush = async () => {
    await Promise.all(
      Array.from(entries.values()).map((entry) =>
        entry.next ? runNext(entry) : entry.queue,
      ),
    );
  };

  const getAllKeys = async () => {
    await flush();
    const names = await storage.getAllKeys();
    const keys = names.filter((name) => !name.endsWith(TEMP_SUFFIX));
    await Promise.all(
      names
        .filter((name) => name.endsWith(TEMP_SUFFIX))
        .map(async (name) => {
          const key = name.slice(0, -TEMP_SUFFIX.length);
          if (!keys.includes(key) && (await getItem(key)) != null) {
            keys.push(key);
          }
        }),
    );
    return keys;
  };

  return { getItem, setItem, removeItem, getAllKeys, flush };
}
