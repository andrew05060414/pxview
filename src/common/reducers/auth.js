import { REHYDRATE } from 'redux-persist';
import {
  AUTH_LOGIN,
  AUTH_SIGNUP,
  AUTH_LOGOUT,
  AUTH_REFRESH_ACCESS_TOKEN,
  AUTH_REHYDRATE,
} from '../constants/actionTypes';

const nextSessionGeneration = (value) => {
  const generation = Number(value);
  return Number.isFinite(generation) && generation >= 0 ? generation + 1 : 1;
};

export default function auth(
  state = {
    loading: false,
    loaded: false,
    user: null,
    rehydrated: false,
    needsTokenRefresh: false,
    loggedOut: false,
    sessionGeneration: 0,
  },
  action,
) {
  switch (action.type) {
    case AUTH_LOGOUT.SUCCESS:
      return {
        ...state,
        user: null,
        // Not in the initial state, where it would make a saved slice differ
        // from the migration baseline of a version that did not have it.
        lastUserId: state.user?.id ?? state.lastUserId,
        loading: false,
        loaded: false,
        needsTokenRefresh: false,
        loggedOut: true,
        sessionGeneration: nextSessionGeneration(state.sessionGeneration),
      };
    case AUTH_LOGIN.REQUEST:
    case AUTH_SIGNUP.REQUEST:
    case AUTH_REFRESH_ACCESS_TOKEN.REQUEST:
      return {
        ...state,
        loading: true,
      };
    case AUTH_LOGIN.SUCCESS:
    case AUTH_REFRESH_ACCESS_TOKEN.SUCCESS:
      return {
        ...state,
        loading: false,
        loaded: true,
        user: action.payload.user,
        timestamp: action.payload.timestamp,
        needsTokenRefresh: false,
        loggedOut: false,
        ...(action.type === AUTH_LOGIN.SUCCESS
          ? { sessionGeneration: nextSessionGeneration(state.sessionGeneration) }
          : {}),
      };
    case AUTH_LOGIN.FAILURE:
    case AUTH_SIGNUP.FAILURE:
      return {
        ...state,
        loading: false,
        loaded: true,
      };
    case AUTH_REFRESH_ACCESS_TOKEN.FAILURE:
      return {
        ...state,
        loading: false,
        loaded: true,
        needsTokenRefresh: Boolean(state.user),
      };
    case REHYDRATE:
      return {
        ...state,
        ...(action.payload && action.payload.auth),
        // a request of the previous run can no longer finish
        loading: false,
        rehydrated: false,
        needsTokenRefresh: false,
      };
    case AUTH_REHYDRATE.SUCCESS:
      return {
        ...state,
        rehydrated: true,
      };
    default:
      return state;
  }
}
