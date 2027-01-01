import { NativeModules } from 'react-native';
import {
  BOOKMARK_ILLUST,
  BOOKMARK_NOVEL,
  FOLLOW_USER,
  AUTH_LOGIN,
  AUTH_LOGOUT,
} from '../constants/actionTypes';
import { BOOKMARK_TYPES } from '../constants';
import { isBackendUrlAllowed } from './backendUrl';
import { createActivityOutbox } from './activityOutbox';

const actions = [
  [BOOKMARK_NOVEL, 'novelId', 'novels', 'bookmark_novel'],
  [BOOKMARK_ILLUST, 'illustId', 'illusts', 'bookmark_illust'],
  [FOLLOW_USER, 'userId', 'users', 'follow_author'],
];

// Capture the previous flag before the optimistic reducer updates it.
export const eventMiddleware =
  (reporter, getSource = () => undefined) =>
  ({ getState }) => {
    const pending = new Map();
    return (next) => (action) => {
      // The middleware runs before the root reducer's session guard. Do not
      // turn an old account's result into an event for the new session.
      const requestEpoch = action.meta?.entityRequest?.epoch;
      if (
        requestEpoch !== undefined &&
        requestEpoch !== (getState().entities?.flagSync?.epoch ?? 0)
      ) {
        return next(action);
      }
      if (
        action.type === AUTH_LOGOUT.SUCCESS ||
        (action.type === AUTH_LOGIN.SUCCESS &&
          action.payload.user.id !== getState().auth?.user?.id)
      ) {
        pending.clear();
      }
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
            ...getSource(),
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

// Keep a strict origin boundary independent of the URL path and its spelling.
export const eventOrigin = (url) => {
  const match =
    typeof url === 'string' &&
    /^(https?):\/\/([\w.-]+|\[[\da-f:]+\])(?::(\d+))?(?:\/[^?#\s\\]*)?$/i.exec(url);
  if (!match) return '';
  const scheme = match[1].toLowerCase();
  const port = match[3] ? Number(match[3]) : scheme === 'https' ? 443 : 80;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return '';
  return `${scheme}://${match[2].toLowerCase()}:${port}`;
};
export const isEndpointAllowed = (url) =>
  !!eventOrigin(url) && isBackendUrlAllowed(url);
export const mayDeliver = (saved) => {
  const origin = eventOrigin(saved.endpoint);
  return (
    isEndpointAllowed(saved.endpoint) &&
    (!origin.startsWith('http:') || saved.httpConsentOrigin === origin)
  );
};

export function createReporter() {
  let state = defaults;
  // Its own request, so that switching activity off leaves bookmarks alone.
  let activityRequest;
  const activity = createActivityOutbox(() => storage);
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
  const prompts = new WeakMap();
  const notify = () => listeners.forEach((fn) => fn());
  function serialize(job) {
    const result = writes.then(job);
    writes = result.catch(silent);
    return result;
  }
  async function persist(updated, onCommit) {
    // Keychain can be temporarily locked. Keep that observation in memory,
    // not in the durable configuration that must survive a later unlock.
    const durable = { ...updated };
    delete durable.tokenUnavailable;
    await storage.setItem(storageKey, JSON.stringify(durable));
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
    if (offline || active || !state.enabled) return;
    const activityDue = state.activityOn ? activity.due() : Infinity;
    if (!state.queue.length && activityDue === Infinity) return;
    // Hold invalid addresses and legacy LAN HTTP until explicitly approved.
    if (!mayDeliver(state)) return;
    const entry =
      state.queue.length &&
      state.queue.reduce((a, b) => (a.due <= b.due ? a : b));
    const now = Date.now();
    if (!entry || (!force && entry.due > now)) {
      // One request at a time, since only the last one can be cancelled.
      if (activityDue <= now) {
        sendActivity();
        return;
      }
      const due = Math.min(entry ? entry.due : Infinity, activityDue);
      timer = setTimeout(() => retry(), due - now);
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
  function sendActivity() {
    active = true;
    const batch = activity.batch();
    const { endpoint } = state;
    const requestToken = token;
    const requestDestination = destinationGeneration;
    const requestGeneration = deliveryGeneration;
    const request = {};
    activityRequest = request;
    Promise.resolve()
      .then(() => {
        // The settings may have changed since, and with them who may get this.
        if (
          request !== activityRequest ||
          requestGeneration !== deliveryGeneration
        )
          return 0;
        return NativeModules.PXEventTransport.post(
          endpoint + '/api/events/pxview/batch',
          requestToken,
          JSON.stringify({ events: batch }),
        );
      })
      .catch(() => 0) // no answer
      .then((status) =>
        serialize(async () => {
          const ok = status >= 200 && status < 300;
          // Switched off meanwhile, or for another server.
          if (
            request !== activityRequest ||
            requestDestination !== destinationGeneration
          )
            return;
          // Cancelled by a change of the settings or by going offline.
          if (!ok && (requestGeneration !== deliveryGeneration || offline))
            return;
          activity.settle(batch, status);
          const redirected =
            !ok && ((status >= 300 && status < 400) || !!state.redirected);
          if (redirected !== !!state.redirected)
            await persistOrKeep({ ...state, redirected });
          notify();
        }),
      )
      .then(() => {
        if (request === activityRequest) activityRequest = undefined;
        active = null;
        retry();
      });
  }
  return {
    snapshot: () => state,
    activityCount: activity.size,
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
          // Older builds may have persisted a transient Keychain read error.
          // Recompute it from the authoritative slot on every startup.
          delete saved.tokenUnavailable;
          token = '';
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
          await activity.load(eventOrigin(saved.endpoint)).catch(silent);
          // The app may have been closed before this was done.
          if (!saved.activityOn) await activity.clear();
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
        if (status === 'background') {
          serialize(async () => {
            activity.flush();
            retry();
          });
        }
      });
    },
    // Decisions made in the settings UI cover only the displayed state, destination
    // and enable/disable operation. Never apply a late decision to a new queue.
    configure(enabled, url, newSecret, decision) {
      return serialize(async () => {
        const endpoint = url.trim().replace(/\/+$/, '');
        const secret = newSecret?.trim();
        const changed = endpoint !== state.endpoint;
        const preview = decision?.preview;
        const offered = preview && prompts.get(preview);
        if (
          decision &&
          (!offered ||
            preview.from !== state ||
            preview.to !== endpoint ||
            preview.enabled !== enabled ||
            offered.secret !== secret)
        )
          throw new Error('staleDecision');
        if (preview) prompts.delete(preview);
        if (!enabled && !changed && secret === undefined) {
          // Switching reporting off must also work with unreadable credentials.
          // Keep the queue and vault pointer untouched; this is not consent.
          await persist({ ...state, enabled: false }, () => {
            deliveryGeneration += 1;
            if (active) NativeModules.PXEventTransport?.cancel();
          });
          clearTimeout(timer);
          return;
        }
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
        const origin = eventOrigin(endpoint);
        const previous = eventOrigin(state.endpoint);
        const moved = changed && (!origin || origin !== previous);
        if (moved && endpoint && state.hasToken && secret === undefined)
          throw new Error('Token');
        const prompt = (reason, queueChoice) => {
          const error = new Error(reason);
          error.preview = Object.freeze({ from: state, to: endpoint, enabled });
          prompts.set(error.preview, { reason, queueChoice, secret });
          throw error;
        };
        const hasWaiting =
          moved && (state.queue.length > 0 || activity.size() > 0);
        const choice =
          offered?.reason === 'queue' ? decision.choice : offered?.queueChoice;
        const discard = hasWaiting && choice === 'discard';
        const send = hasWaiting && !!endpoint && choice === 'send';
        if (hasWaiting && !discard && !send) prompt('queue');
        const http = origin.startsWith('http:');
        const alreadyApproved =
          http && origin === previous && state.httpConsentOrigin === origin;
        const approvedNow =
          offered?.reason === 'confirmHttp' && decision.allowHttp === true;
        if (enabled && http && !alreadyApproved && !approvedNow)
          prompt('confirmHttp', choice);
        const nextToken = secret === undefined && !moved ? token : secret || '';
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
            ...(http && (alreadyApproved || (enabled && approvedNow))
              ? { httpConsentOrigin: origin }
              : {}),
            ...(nextToken ? { credentialSlot } : {}),
            ...(state.activityOn ? { activityOn: true } : {}),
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
            failed: (changed || !!decision) && !!state.failed,
          },
          () => {
            token = nextToken;
            if (changed) destinationGeneration += 1;
            if (generationChanged) {
              deliveryGeneration += 1;
              activity.retarget(origin, discard);
            }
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
    // Browsing and reading, see activityTracker.js. Off until the user turns it
    // on: consent to report bookmarks does not cover it.
    isRecording: () => state.enabled && !!state.activityOn,
    record(event) {
      serialize(async () => {
        if (!state.enabled || !state.activityOn) return;
        activity.add(event);
        notify();
        retry();
      }).catch(silent);
    },
    setActivity(on) {
      return serialize(async () => {
        await persist({ ...state, activityOn: on }, () => {
          if (on || !activityRequest) return;
          activityRequest = undefined;
          NativeModules.PXEventTransport?.cancel();
        });
        if (!on) await activity.clear();
        notify();
      });
    },
    retry: () => {
      activity.reset();
      retry(true);
    },
  };
}

export const reporter = createReporter();
