// Browsing and reading events waiting for PXRead. They come far more often than
// bookmarks, so they are kept, saved and sent in groups.
export const activityStorageKey = 'pxview.activity.v1';
export const MAX_EVENTS = 1000;
// Android cannot read back a single AsyncStorage row over 2 MB, and one of
// these characters takes up to 3 bytes there. The oldest events go first.
export const MAX_CHARS = 600 * 1000;
export const BATCH_SIZE = 50;
export const FLUSH_MS = 60 * 1000;
const SAVE_MS = 10 * 1000;
const FIRST_RETRY_MS = 30 * 1000;
const LAST_RETRY_MS = 60 * 60 * 1000;
const MAX_REFUSALS = 3;

export function createActivityOutbox(getStorage) {
  // The server these events were recorded for. They never go to another one
  // unless the user says so in the settings.
  let origin = '';
  let events = [];
  let due = Infinity;
  let failures = 0;
  let refusals = 0;
  let saveTimer;
  let saving = Promise.resolve();

  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    let value = JSON.stringify({ origin, events });
    while (value.length > MAX_CHARS) {
      events = events.slice(Math.ceil(events.length / 10));
      value = JSON.stringify({ origin, events });
    }
    saving = saving
      .then(() => getStorage().setItem(activityStorageKey, value))
      .catch(() => {});
    return saving;
  };
  const saveSoon = () => {
    if (!saveTimer) saveTimer = setTimeout(save, SAVE_MS);
  };
  const reset = () => {
    failures = 0;
    refusals = 0;
    due = events.length ? 0 : Infinity;
  };
  const clear = () => {
    // What was sent may still be saved until the timer runs.
    if (!events.length && !saveTimer) return saving;
    events = [];
    reset();
    return save();
  };

  return {
    size: () => events.length,
    // When the next batch may be sent.
    due: () => due,
    batch: () => events.slice(0, BATCH_SIZE),
    async load(currentOrigin) {
      origin = currentOrigin;
      const saved = JSON.parse(
        (await getStorage().getItem(activityStorageKey)) || '{}',
      );
      if (!Array.isArray(saved.events)) return;
      if (saved.origin === origin) {
        events = saved.events;
        reset();
      } else {
        save();
      }
    },
    add(event) {
      events = [...events, event].slice(-MAX_EVENTS);
      if (!failures) {
        due =
          events.length >= BATCH_SIZE
            ? 0
            : Math.min(due, Date.now() + FLUSH_MS);
      }
      saveSoon();
    },
    // The app may be gone soon: save now, and send unless the server is failing.
    flush() {
      if (!events.length) return;
      if (!failures) due = 0;
      save();
    },
    settle(batch, status) {
      const refused = [400, 413, 422].includes(status);
      refusals = refused ? refusals + 1 : 0;
      if ((status >= 200 && status < 300) || refusals >= MAX_REFUSALS) {
        const sent = new Set(batch);
        events = events.filter((event) => !sent.has(event));
        failures = 0;
        refusals = 0;
        due = Infinity;
        if (events.length) {
          due = events.length >= BATCH_SIZE ? 0 : Date.now() + FLUSH_MS;
        }
        saveSoon();
        return;
      }
      // Also for 401 and for a PXRead without this address yet: waiting costs
      // nothing, and the limit above keeps the queue small.
      due =
        Date.now() + Math.min(FIRST_RETRY_MS * 2 ** failures, LAST_RETRY_MS);
      failures += 1;
    },
    retarget(nextOrigin, discard) {
      if (discard) clear();
      if (nextOrigin !== origin) {
        origin = nextOrigin;
        if (events.length) save();
      }
      reset();
    },
    reset,
    clear,
  };
}
