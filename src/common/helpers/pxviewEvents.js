import { NativeModules } from 'react-native';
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
          const event = {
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
          };
          pending.set(key, { event, request: action });
        }
      } else {
        const held = pending.get(key);
        const request = action.meta?.request;
        // After quick taps, a late answer to an earlier one changes nothing.
        if (!held || (request && request !== held.request)) return next(action);
        pending.delete(key);
        if (action.type === types.SUCCESS)
          reporter.enqueue({
            ...held.event,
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

const hostOf = (endpoint) =>
  endpoint
    .match(/^https?:\/\/([\w.-]+|\[[\da-f:]+\])(?::\d+)?(?:\/[^?#\s]*)?$/i)?.[1]
    .toLowerCase();
// Events name private bookmarks and carry the token, so http only within the
// local network.
export const isEndpointAllowed = (endpoint) =>
  isBackendUrlAllowed(endpoint) && !!hostOf(endpoint);

export function createReporter() {
  let state = defaults;
  let offline = false;
  let storage,
    credentials,
    token = '',
    timer,
    active;
  // Generations are local to this reporter. No request survives a restart.
  let destinationGeneration = 0;
  let deliveryGeneration = 0;
  let writes = Promise.resolve();
  const listeners = new Set();
  const notify = () => listeners.forEach((fn) => fn());
  function serialize(job) {
    const result = writes.then(job);
    writes = result.catch(silent);
    return result;
  }
  async function persist(updated, onCommit) {
    await storage.setItem(storageKey, JSON.stringify(updated));
    state = updated;
    onCommit?.();
    notify();
  }
  // Without storage the state counts until the app is closed.
  const persistOrKeep = (updated) =>
    persist(updated).catch(() => {
      state = updated;
      notify();
    });
  function retry(force = false) {
    clearTimeout(timer);
    if (offline || active || !state.enabled || !state.queue.length) return;
    // Held until the user enters another address.
    if (!isEndpointAllowed(state.endpoint)) return;
    const entry = state.queue.reduce((a, b) => (a.due <= b.due ? a : b));
    const delay = entry.due - Date.now();
    if (!force && delay > 0) {
      timer = setTimeout(() => retry(), delay);
      return;
    }
    active = true;
    const { endpoint } = state;
    const requestToken = token;
    const requestDestination = destinationGeneration;
    const requestGeneration = deliveryGeneration;
    Promise.resolve()
      .then(() =>
        // Not fetch: React Native always follows redirects there, which hands
        // the event to another address. This one has no cookies either.
        NativeModules.PXEventTransport.post(
          endpoint + '/api/events/pxview',
          requestToken,
          JSON.stringify(entry.event),
        ),
      )
      .catch(() => 0) // no answer
      .then((status) =>
        serialize(async () => {
          const ok = status >= 200 && status < 300;
          const redirected = status >= 300 && status < 400;
          // Moving away and back is still a new destination decision. A late
          // ACK from a different destination cannot consume this queue.
          if (requestDestination !== destinationGeneration) return;
          // Configuration resets clone rows but retain the same event object.
          // An ACK for that event at the unchanged destination proves delivery
          // even if the user rotated the token or disabled reporting meanwhile.
          const current = state.queue.find((row) => row.event === entry.event);
          if (!current) return;
          const stale = requestGeneration !== deliveryGeneration;
          if (!ok && (stale || !state.enabled || offline)) return;
          const queue = state.queue.filter((row) => row !== current);
          // Legacy rows only recorded backoff, not the kind of failure.
          // Never infer an explicit rejection from those ambiguous attempts.
          const rejections = current.rejections ?? 0;
          const rejected = status >= 400 && status < 600;
          const dropped = rejected && rejections >= MAX_ATTEMPTS;
          if (!ok && !dropped) {
            queue.push({
              ...current,
              attempts: Math.min(current.attempts + 1, MAX_ATTEMPTS),
              rejections: rejections + (rejected ? 1 : 0),
              due: Date.now() + 5000 * 2 ** current.attempts,
            });
          }
          await persistOrKeep({
            ...state,
            queue,
            // given up, the settings page tells the user
            failed: dropped || ((stale || !ok) && !!state.failed),
            redirected: stale
              ? !!state.redirected
              : !ok && (redirected || !!state.redirected),
          });
        }),
      )
      .then(() => {
        active = null;
        retry();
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
              token = (
                await credentials.read(saved.endpoint, saved.credentialSlot)
              ).trim();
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
    // `waiting` says what to do with the events that wait when the address
    // changes: 'send' them to the new one, or 'discard' them.
    configure(enabled, url, newSecret, waiting) {
      return serialize(async () => {
        const endpoint = url.trim().replace(/\/+$/, '');
        const secret = newSecret?.trim();
        const changed = endpoint !== state.endpoint;
        if (state.tokenUnavailable && secret === undefined)
          throw new Error('Token');
        // Turning it off has to work with a held address too.
        const turnOff = !enabled && !changed && !secret;
        if (
          !turnOff &&
          (enabled || endpoint || secret) &&
          !isEndpointAllowed(endpoint)
        )
          throw new Error('URL');
        // What an http header can carry. Android refuses to send the rest.
        if (secret && !/^[ -~]+$/.test(secret)) throw new Error('TokenText');
        // Token and events are for the saved host, and encrypted if they were.
        // Only the user can decide to send them elsewhere, and the old address
        // may never answer again.
        const isHttps = (address) => /^https:/i.test(address);
        const elsewhere =
          changed &&
          (hostOf(endpoint) !== hostOf(state.endpoint) ||
            (isHttps(state.endpoint) && !isHttps(endpoint)));
        if (elsewhere && endpoint && token && secret === undefined)
          throw new Error('Token');
        const discard = elsewhere && waiting === 'discard';
        const send = elsewhere && !!endpoint && waiting === 'send';
        if (elsewhere && state.queue.length && !discard && !send)
          throw new Error('queue');
        const nextToken =
          secret === undefined && !elsewhere ? token : secret || '';
        // Stage the new secret in the inactive service. The durable config
        // always names the sole authoritative one; never guess the other slot.
        const priorSlot = state.credentialSlot ?? 0;
        const tokenChanged =
          nextToken !== token ||
          (!!state.tokenUnavailable && secret !== undefined);
        const generationChanged =
          changed || tokenChanged || enabled !== state.enabled;
        const stage = !!nextToken && (changed || tokenChanged);
        const credentialSlot = stage ? (priorSlot === 0 ? 1 : 0) : priorSlot;
        const clear = !nextToken && (state.hasToken || secret === '');
        if (stage) await credentials.write(endpoint, nextToken, credentialSlot);
        await persist(
          {
            enabled,
            endpoint,
            hasToken: !!nextToken,
            ...(nextToken ? { credentialSlot } : {}),
            queue: discard
              ? []
              : changed || tokenChanged
              ? state.queue.map((row) => ({
                  ...row,
                  attempts: 0,
                  rejections: 0,
                  due: 0,
                }))
              : state.queue,
            redirected: !changed && !tokenChanged && !!state.redirected,
            // Given up while the user was asked where to send them.
            failed: !!waiting && !!state.failed,
          },
          () => {
            token = nextToken;
            if (changed) destinationGeneration += 1;
            if (generationChanged) deliveryGeneration += 1;
            if (active && (!enabled || changed || tokenChanged))
              NativeModules.PXEventTransport?.cancel();
          },
        );
        // Never retire the old credential before the new config commits.
        // A crash before cleanup leaves an ignored copy, not a lost token.
        if (clear) await credentials.clear?.().catch(silent);
        else if (stage) await credentials.retire?.(priorSlot).catch(silent);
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
        await persistOrKeep({
          ...state,
          queue: [
            ...state.queue,
            { event, attempts: 0, rejections: 0, due: 0 },
          ],
        });
        retry();
      }).catch(silent);
    },
    retry: () => retry(true),
  };
}

export const reporter = createReporter();
