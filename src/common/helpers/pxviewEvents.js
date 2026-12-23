import {
  BOOKMARK_ILLUST,
  BOOKMARK_NOVEL,
  FOLLOW_USER,
  AUTH_LOGOUT,
} from '../constants/actionTypes';
import { BOOKMARK_TYPES } from '../constants';
import { isBackendUrlAllowed } from './backendUrl';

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
        const follow = types === FOLLOW_USER;
        const { entities } = getState();
        // An author opened from a link is only known from the profile.
        const item =
          entities?.[collection]?.[id] ??
          (follow ? entities?.userProfiles?.[id]?.user : undefined);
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
const isEndpoint = (url) =>
  isBackendUrlAllowed(url) &&
  /^https?:\/\/(?:[\w.-]+|\[[\da-f:]+\])(?::\d+)?(?:\/[^?#\s]*)?$/i.test(url);
const hostOf = (endpoint) => endpoint.split(/[/:]+/)[1]?.toLowerCase();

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
    // Held until the user enters another address.
    if (!isBackendUrlAllowed(state.endpoint)) return;
    const entry = state.queue.reduce((a, b) => (a.due <= b.due ? a : b));
    const delay = entry.due - Date.now();
    if (!force && delay > 0) {
      timer = setTimeout(() => retry(), delay);
      return;
    }
    const controller = new AbortController();
    active = controller;
    const timeout = setTimeout(() => controller.abort(), 10000);
    const { endpoint } = state;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    Promise.resolve()
      .then(() =>
        fetch(endpoint + '/api/events/pxview', {
          method: 'POST',
          headers,
          body: JSON.stringify(entry.event),
          signal: controller.signal,
          credentials: 'omit',
        }),
      )
      .then((response) => response.ok)
      .catch(() => false)
      .then((ok) =>
        serialize(async () => {
          if (
            !state.queue.includes(entry) ||
            !state.enabled ||
            (!ok && offline)
          )
            return;
          const queue = state.queue.filter((row) => row !== entry);
          let failed = !ok && state.failed;
          if (!ok && entry.attempts < 5) {
            queue.push({
              ...entry,
              attempts: entry.attempts + 1,
              due: Date.now() + 5000 * 2 ** entry.attempts,
            });
          } else if (!ok) {
            failed = true; // given up, the settings page tells the user
          }
          await persist({ ...state, queue, failed });
        }),
      )
      .then(() => {
        active = null;
        retry();
      })
      .catch(() => {
        active = null;
      })
      .finally(() => clearTimeout(timeout));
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
        // Turning it off has to work with a held address too.
        const turnOff = !enabled && !changed && !secret;
        if (!turnOff && (enabled || endpoint || secret) && !isEndpoint(endpoint))
          throw new Error('URL');
        const held = !!state.endpoint && !isBackendUrlAllowed(state.endpoint);
        const keepsToken =
          !changed || (held && hostOf(endpoint) === hostOf(state.endpoint));
        if (changed && state.queue.length) {
          // Nothing is sent to a held address, so its queue has to move on.
          if (!held || !endpoint) throw new Error('queue');
          // Without the token another host would refuse the queue.
          if (!keepsToken && token && secret === undefined)
            throw new Error('Token');
        }
        const nextToken =
          secret === undefined && keepsToken ? token : secret || '';
        if (nextToken && (changed || nextToken !== token))
          await credentials.write(endpoint, nextToken);
        await persist({
          enabled,
          endpoint,
          hasToken: !!nextToken,
          queue: changed
            ? state.queue.map((row) => ({ ...row, attempts: 0, due: 0 }))
            : state.queue,
        });
        if ((token || secret === '') && !nextToken)
          await credentials.clear?.().catch(silent);
        token = nextToken;
        if (!enabled || changed) active?.abort();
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
