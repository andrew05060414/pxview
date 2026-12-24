// import merge from 'lodash.merge';
import {
  BOOKMARK_ILLUST,
  UNBOOKMARK_ILLUST,
  BOOKMARK_NOVEL,
  UNBOOKMARK_NOVEL,
  FOLLOW_USER,
  UNFOLLOW_USER,
  AUTH_LOGOUT,
  WALKTHROUGH_ILLUSTS,
} from '../constants/actionTypes';

const FLAGS = {
  illusts: 'is_bookmarked',
  novels: 'is_bookmarked',
  users: 'is_followed',
};

// A user opened by a link may only be known from the profile.
const getItem = (entities, type, id) =>
  entities[type]?.[id] ||
  (type === 'users' ? entities.userProfiles?.[id]?.user : undefined);

const setFlag = (state, type, id, value) => {
  const flag = FLAGS[type];
  const item = state[type][id];
  const nextState =
    !item || item[flag] === value
      ? state
      : {
          ...state,
          [type]: { ...state[type], [id]: { ...item, [flag]: value } },
        };
  const profile = type === 'users' && state.userProfiles[id];
  if (!profile || profile.user[flag] === value) {
    return nextState;
  }
  return {
    ...nextState,
    userProfiles: {
      ...state.userProfiles,
      [id]: { ...profile, user: { ...profile.user, [flag]: value } },
    },
  };
};

// Users of comments come without the follow state, and a profile tells it apart
// from the user.
const mergeUsers = (state, { users = {}, userProfiles = {} }) => {
  const merged = { ...state.users };
  Object.keys({ ...users, ...userProfiles }).forEach((id) => {
    const user = { ...merged[id], ...users[id] };
    const isFollowed =
      userProfiles[id]?.user?.is_followed ??
      user.is_followed ??
      state.userProfiles[id]?.user?.is_followed;
    if (users[id] || merged[id]) {
      merged[id] =
        isFollowed === undefined ? user : { ...user, is_followed: isFollowed };
    }
  });
  return merged;
};

const getPendingKey = (type, id) => `${type}:${id}`;

export const isFlagPending = ({ pendingFlags }, type, id) =>
  Boolean(pendingFlags?.[getPendingKey(type, id)]);

// The values that Pixiv is known to hold.
export const withSavedFlags = (state) =>
  Object.values(state.pendingFlags || {}).reduce(
    (prev, { type, id, saved }) => setFlag(prev, type, id, saved),
    { ...state, pendingFlags: {} },
  );

// Shows the change at once. Until Pixiv answers, pendingFlags keeps the value
// it is known to hold (saved) and the open requests in the order of the taps.
const requestFlag = (state, type, id, value, request) => {
  const item = getItem(state, type, id);
  if (!item) {
    return state;
  }
  const key = getPendingKey(type, id);
  const pending = state.pendingFlags[key] || {
    type,
    id,
    saved: item[FLAGS[type]],
    requests: [],
  };
  return {
    ...setFlag(state, type, id, value),
    pendingFlags: {
      ...state.pendingFlags,
      [key]: {
        ...pending,
        requests: [...pending.requests, { request, value }],
      },
    },
  };
};

const answerFlag = (state, type, id, { meta }, isAccepted) => {
  const key = getPendingKey(type, id);
  const { [key]: pending, ...pendingFlags } = state.pendingFlags;
  const index = pending
    ? pending.requests.findIndex(({ request }) => request === meta?.request)
    : -1;
  if (index === -1) {
    // Outdated: a later tap was accepted, or the user has logged out.
    return state;
  }
  const saved = isAccepted
    ? pending.requests[index].value
    : meta.saved ?? pending.saved;
  // What was tapped before an accepted request no longer matters.
  const requests = pending.requests.filter((_, i) =>
    isAccepted ? i > index : i !== index,
  );
  if (requests.length) {
    pendingFlags[key] = { ...pending, saved, requests };
  }
  const shown = requests.length ? requests[requests.length - 1].value : saved;
  return setFlag({ ...state, pendingFlags }, type, id, shown);
};

export function clearFlags(state) {
  return {
    ...state,
    illusts: Object.keys(state.illusts).reduce((prev, key) => {
      prev[key] = {
        ...state.illusts[key],
        is_bookmarked: false,
      };
      return prev;
    }, {}),
    novels: Object.keys(state.novels).reduce((prev, key) => {
      prev[key] = {
        ...state.novels[key],
        is_bookmarked: false,
      };
      return prev;
    }, {}),
    users: Object.keys(state.users).reduce((prev, key) => {
      prev[key] = {
        ...state.users[key],
        is_followed: false,
      };
      return prev;
    }, {}),
    userProfiles: Object.keys(state.userProfiles).reduce((prev, key) => {
      prev[key] = {
        ...state.userProfiles[key],
        user: {
          ...state.userProfiles[key].user,
          is_followed: false,
        },
      };
      return prev;
    }, {}),
    pendingFlags: {},
  };
}

export default function entities(
  state = {
    illusts: {},
    illustComments: {},
    novels: {},
    novelComments: {},
    users: {},
    userPreviews: {},
    userProfiles: {},
    pendingFlags: {},
  },
  action,
) {
  if (action && action.payload && action.payload.entities) {
    // const t0 = performance.now();
    // const newState = merge({}, state, action.payload.entities);
    // const t1 = performance.now();
    // console.log(`took ${t1 - t0} milliseconds.`);
    // return merge({}, state, action.payload.entities);
    // https://github.com/reactjs/redux/issues/1262
    // const t0 = performance.now();
    let newState = { ...state };
    // The login screen loads works without an account, so Pixiv does not tell
    // what the last user, who may log in again, likes and follows.
    const isWithoutAccount = action.type === WALKTHROUGH_ILLUSTS.SUCCESS;
    Object.keys(action.payload.entities).forEach((type) => {
      if (type === 'pendingFlags') {
        // From REHYDRATE: no request survives a restart.
        return;
      }
      const entity = action.payload.entities[type];
      newState[type] = {
        ...newState[type],
        ...entity,
        ...(isWithoutAccount && state[type]),
      };
    });
    if (!isWithoutAccount) {
      newState.users = mergeUsers(state, action.payload.entities);
    }
    Object.keys(state.pendingFlags).forEach((key) => {
      const pending = state.pendingFlags[key];
      const { type, id } = pending;
      const saved = getItem(action.payload.entities, type, id)?.[FLAGS[type]];
      if (typeof saved === 'boolean' && !isWithoutAccount) {
        newState.pendingFlags = {
          ...newState.pendingFlags,
          [key]: { ...pending, saved },
        };
        // The answer may not know yet of the last tap.
        const { value } = pending.requests[pending.requests.length - 1];
        newState = setFlag(newState, type, id, value);
      }
    });
    // const t1 = performance.now();
    // console.log(`took ${t1 - t0} milliseconds.`);
    return newState;
  }
  const { illustId, novelId, userId } = action.payload || {};
  switch (action.type) {
    case BOOKMARK_ILLUST.REQUEST:
      return requestFlag(state, 'illusts', illustId, true, action);
    case UNBOOKMARK_ILLUST.REQUEST:
      return requestFlag(state, 'illusts', illustId, false, action);
    case BOOKMARK_ILLUST.SUCCESS:
    case UNBOOKMARK_ILLUST.SUCCESS:
      return answerFlag(state, 'illusts', illustId, action, true);
    case BOOKMARK_ILLUST.FAILURE:
    case UNBOOKMARK_ILLUST.FAILURE:
      return answerFlag(state, 'illusts', illustId, action, false);
    case BOOKMARK_NOVEL.REQUEST:
      return requestFlag(state, 'novels', novelId, true, action);
    case UNBOOKMARK_NOVEL.REQUEST:
      return requestFlag(state, 'novels', novelId, false, action);
    case BOOKMARK_NOVEL.SUCCESS:
    case UNBOOKMARK_NOVEL.SUCCESS:
      return answerFlag(state, 'novels', novelId, action, true);
    case BOOKMARK_NOVEL.FAILURE:
    case UNBOOKMARK_NOVEL.FAILURE:
      return answerFlag(state, 'novels', novelId, action, false);
    case FOLLOW_USER.REQUEST:
      return requestFlag(state, 'users', userId, true, action);
    case UNFOLLOW_USER.REQUEST:
      return requestFlag(state, 'users', userId, false, action);
    case FOLLOW_USER.SUCCESS:
    case UNFOLLOW_USER.SUCCESS:
      return answerFlag(state, 'users', userId, action, true);
    case FOLLOW_USER.FAILURE:
    case UNFOLLOW_USER.FAILURE:
      return answerFlag(state, 'users', userId, action, false);
    case AUTH_LOGOUT.SUCCESS:
      // The open requests are cut off, so their answers never arrive.
      return withSavedFlags(state);
    default:
      return state;
  }
}
