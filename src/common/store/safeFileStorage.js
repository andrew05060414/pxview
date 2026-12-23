import { Platform } from 'react-native';

const TEMP_SUFFIX = '.tmp';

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

// Wraps redux-persist-filesystem-storage so that a stored file is always
// complete, whenever the app is killed.
//
// - Reads, writes and removals of one key never overlap, and only the latest
//   value waits behind a running write. A caller is settled by the write that
//   covers its value, and rejected when that write failed.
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

  const readOrNull = async (key) => {
    try {
      return await storage.getItem(key);
    } catch (_err) {
      return null;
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
      !isCompleteJson(await readOrNull(entry.key))
    ) {
      const text = await readOrNull(tempKey);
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

  const remove = async (entry) => {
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

  const replaceNext = (entry, run) =>
    new Promise((resolve, reject) => {
      const waiting = entry.next ? entry.next.waiting : [];
      entry.next = { run, waiting: [...waiting, { resolve, reject }] };
      enqueue(entry, async () => {
        const { next } = entry;
        if (!next) {
          // An earlier turn in the queue already took the latest value.
          return;
        }
        entry.next = null;
        try {
          await next.run();
          next.waiting.forEach((caller) => caller.resolve());
        } catch (err) {
          next.waiting.forEach((caller) => caller.reject(err));
        }
      });
    });

  const setItem = (key, value) => {
    const entry = getEntry(key);
    return replaceNext(entry, () => replaceFile(entry, value));
  };

  const removeItem = (key) => {
    const entry = getEntry(key);
    return replaceNext(entry, () => remove(entry));
  };

  // Always reads the file, so callers can check what was really stored.
  const getItem = (key) => {
    const entry = getEntry(key);
    return enqueue(entry, async () => {
      const standIn = await readStandIn(entry);
      return standIn === null ? storage.getItem(key) : standIn;
    });
  };

  const getAllKeys = async () => {
    await Promise.all(Array.from(entries.values()).map(({ queue }) => queue));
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

  return { getItem, setItem, removeItem, getAllKeys };
}
