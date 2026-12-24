import { REHYDRATE } from 'redux-persist';
import {
  AUTH_LOGIN,
  AUTH_LOGOUT,
  FOLLOWING_INSIGHTS,
} from '../constants/actionTypes';

const initState = {
  syncing: false,
  cancelRequested: false,
  progress: {
    pagesDone: 0,
    authorsSynced: 0,
  },
  lastSyncedAt: null,
  error: null,
  authors: {},
};

const mergeAuthors = (authors, batch) => {
  const nextAuthors = { ...authors };
  (batch || []).forEach((author) => {
    nextAuthors[author.id] = author;
  });
  return nextAuthors;
};

export default function followingInsights(state = initState, action) {
  switch (action.type) {
    case FOLLOWING_INSIGHTS.SYNC_START:
      return {
        ...state,
        syncing: true,
        cancelRequested: false,
        progress: {
          pagesDone: 0,
          authorsSynced: 0,
        },
        error: null,
      };
    case FOLLOWING_INSIGHTS.SYNC_CANCEL:
      return {
        ...state,
        cancelRequested: true,
      };
    case FOLLOWING_INSIGHTS.SYNC_STOP:
      return {
        ...state,
        syncing: false,
        cancelRequested: false,
      };
    case FOLLOWING_INSIGHTS.SYNC_PROGRESS: {
      const { pagesDone, authorsSynced } = action.payload;
      return {
        ...state,
        progress: {
          pagesDone: state.progress.pagesDone + pagesDone,
          authorsSynced: state.progress.authorsSynced + authorsSynced,
        },
      };
    }
    case FOLLOWING_INSIGHTS.SYNC_BATCH:
      return {
        ...state,
        authors: mergeAuthors(state.authors, action.payload.authors),
      };
    case FOLLOWING_INSIGHTS.SYNC_SUCCESS:
      return {
        ...state,
        syncing: false,
        cancelRequested: false,
        lastSyncedAt: action.payload.timestamp,
      };
    case FOLLOWING_INSIGHTS.SYNC_FAILURE:
      return {
        ...state,
        syncing: false,
        cancelRequested: false,
        error: action.payload.error,
      };
    case AUTH_LOGOUT.SUCCESS: {
      const keptForUserId = action.payload?.expiredUserId;
      return keptForUserId
        ? { ...state, syncing: false, cancelRequested: false, keptForUserId }
        : initState;
    }
    case AUTH_LOGIN.SUCCESS: {
      const { keptForUserId, ...insights } = state;
      return keptForUserId && keptForUserId === String(action.payload.user.id)
        ? insights
        : initState;
    }
    case FOLLOWING_INSIGHTS.CLEAR:
      return initState;
    case REHYDRATE: {
      const persisted = action.payload && action.payload.followingInsights;
      if (!persisted || typeof persisted !== 'object') {
        return state;
      }
      // The sync itself does not survive a restart, so neither may its flags.
      return {
        ...state,
        ...persisted,
        syncing: false,
        cancelRequested: false,
      };
    }
    default:
      return state;
  }
}
