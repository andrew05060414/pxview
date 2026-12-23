import { NativeModules } from 'react-native';
import {
  BOOKMARK_ILLUST,
  BOOKMARK_NOVEL,
  FOLLOW_USER,
  AUTH_LOGOUT,
} from '../constants/actionTypes';
import { BOOKMARK_TYPES } from '../constants';

const actions = [
  [BOOKMARK_NOVEL, 'novelId', 'novels', 'bookmark_novel'],
  [BOOKMARK_ILLUST, 'illustId', 'illusts', 'bookmark_illust'],
  [FOLLOW_USER, 'userId', 'users', 'follow_author'],
];

// Capture the previous flag before the optimistic reducer updates it.
export const eventMiddleware =
  (reporter) =>
  ({ getState }) => {
    const pending = new Map();
    return (next) => (action) => {
      if (action.type === AUTH_LOGOUT.SUCCESS) pending.clear();
      const match = actions.find(([types]) =>
        [types.REQUEST, types.SUCCESS, types.FAILURE].includes(action.type),
      );
      if (!match) return next(action);
      const [types, field, collection, type] = match;
      const payload = action.payload;
      const id = payload[field];
      const key = type + ':' + id;
      if (action.type === types.REQUEST) {
        const item = getState().entities?.[collection]?.[id];
        const follow = types === FOLLOW_USER;
        const author = follow ? id : item?.user?.id ?? item?.user;
        if (author && !(follow ? item?.is_followed : item?.is_bookmarked)) {
          const tags = payload.tags?.length ? payload.tags : item?.tags;
          pending.set(key, {
            type,
            item_id: id,
            author_id: author,
            source: 'pxview',
            ...(!follow && {
              title: item?.title?.slice(0, 512),
              tags: Array.isArray(tags)
                ? tags
                    .map((t) => t?.name ?? t)
                    .filter((t) => typeof t === 'string' && t.length <= 128)
                    .slice(0, 100)
                : undefined,
              bookmark_type:
                payload.bookmarkType === BOOKMARK_TYPES.PRIVATE
                  ? 'private'
                  : 'public',
            }),
          });
        }
      } else {
        const event = pending.get(key);
        pending.delete(key);
        if (event && action.type === types.SUCCESS)
          reporter.enqueue({
            ...event,
            ts: new Date(payload.timestamp).toISOString(),
          });
      }
      return next(action);
    };
  };

const storageKey = 'pxview.events.v1';
const defaults = { enabled: false, endpoint: '', queue: [] };
const silent = () => {};
const MAX_ATTEMPTS = 5;

// Events name private bookmarks and carry the token: HTTPS only.
const hostOf = (endpoint) =>
  endpoint
    .match(/^https?:\/\/([\w.-]+)(?::\d+)?(?:\/[^?#\s]*)?$/i)?.[1]
    .toLowerCase();
export const isSecure = (endpoint) =>
  /^https:/i.test(endpoint) && !!hostOf(endpoint);

export function createReporter() {
  let state = defaults;
  let offline = false;
  let storage,
    credentials,
    token = '',
    timer,
    active;
  let writes = Promise.resolve();
  const listeners = new Set();
  const notify = () => listeners.forEach((fn) => fn());
  function serialize(job) {
    const result = writes.then(job);
    writes = result.catch(silent);
    return result;
  }
  async function persist(updated) {
    await storage.setItem(storageKey, JSON.stringify(updated));
    state = updated;
    notify();
  }
  function retry(force = false) {
    clearTimeout(timer);
    if (offline || active || !state.enabled || !state.queue.length) return;
    if (!isSecure(state.endpoint)) return; // held until the user moves to HTTPS
    const entry = state.queue.reduce((a, b) => (a.due <= b.due ? a : b));
    const delay = entry.due - Date.now();
    if (!force && delay > 0) {
      timer = setTimeout(() => retry(), delay);
      return;
    }
    active = true;
    const { endpoint } = state;
    Promise.resolve()
      .then(() =>
        // Not fetch: React Native always follows redirects there, which hands
        // the event to another address. This one has no cookies either.
        NativeModules.PXEventTransport.post(
          endpoint + '/api/events/pxview',
          token,
          JSON.stringify(entry.event),
        ),
      )
      .catch(() => 0) // no answer
      .then((status) =>
        serialize(async () => {
          const ok = status >= 200 && status < 300;
          const redirected = status >= 300 && status < 400;
          if (
            !state.queue.includes(entry) ||
            !state.enabled ||
            (!ok && offline)
          )
            return;
          const queue = state.queue.filter((row) => row !== entry);
          // Only an answer of the server itself can use up an event.
          if (!ok && (!status || redirected || entry.attempts < MAX_ATTEMPTS)) {
            queue.push({
              ...entry,
              attempts: Math.min(entry.attempts + 1, MAX_ATTEMPTS),
              due: Date.now() + 5000 * 2 ** entry.attempts,
            });
          }
          await persist({
            ...state,
            queue,
            redirected: !ok && (redirected || !!state.redirected),
          });
        }),
      )
      .then(() => {
        active = null;
        retry();
      })
      .catch(() => {
        active = null;
      });
  }
  return {
    snapshot: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    start(store, vault, network, app) {
      storage = store;
      credentials = vault;
      serialize(async () => {
        const raw = await storage.getItem(storageKey);
        if (raw) {
          const saved = JSON.parse(raw);
          if (saved.hasToken) {
            try {
              token = await credentials.read(saved.endpoint);
            } catch {
              saved.enabled = false;
              saved.tokenUnavailable = true;
            }
          }
          state = saved;
          notify();
          retry();
        }
      }).catch(silent);

      network.addEventListener(({ isConnected }) => {
        const recovered = offline && isConnected;
        offline = isConnected === false;
        if (offline) clearTimeout(timer);
        if (recovered) retry(true);
      });
      app.addEventListener('change', (status) => {
        if (status === 'active') retry(true);
      });
    },
    configure(enabled, url, secret) {
      return serialize(async () => {
        const endpoint = url.trim().replace(/\/+$/, '');
        const changed = endpoint !== state.endpoint;
        if (state.tokenUnavailable && secret === undefined)
          throw new Error('Token');
        // Turning it off has to work with an old HTTP address too.
        const turnOff = !enabled && !changed && !secret;
        if (!turnOff && (enabled || endpoint || secret) && !isSecure(endpoint))
          throw new Error('URL');
        // The saved address cannot deliver, and the user typed a secure one on
        // the same host: queue and token belong there.
        const moved =
          changed &&
          (!isSecure(state.endpoint) || !!state.redirected) &&
          !!endpoint &&
          hostOf(endpoint) === hostOf(state.endpoint);
        if (changed && !moved && state.queue.length) throw new Error('queue');
        const nextToken =
          secret === undefined && (!changed || moved) ? token : secret || '';
        if (nextToken && (changed || nextToken !== token))
          await credentials.write(endpoint, nextToken);
        await persist({
          enabled,
          endpoint,
          hasToken: !!nextToken,
          queue: moved
            ? state.queue.map((row) => ({ ...row, attempts: 0, due: 0 }))
            : state.queue,
          redirected: !changed && !!state.redirected,
        });
        if ((token || secret === '') && !nextToken)
          await credentials.clear?.().catch(silent);
        token = nextToken;
        if (active && (!enabled || changed))
          NativeModules.PXEventTransport?.cancel();
        retry();
      });
    },
    enqueue(event) {
      serialize(async () => {
        if (
          !state.enabled ||
          state.queue.some(
            (row) =>
              row.event.type === event.type &&
              row.event.item_id === event.item_id,
          )
        )
          return;
        await persist({
          ...state,
          queue: [...state.queue, { event, attempts: 0, due: 0 }],
        });
        retry();
      }).catch(silent);
    },
    retry: () => retry(true),
  };
}

export const reporter = createReporter();
