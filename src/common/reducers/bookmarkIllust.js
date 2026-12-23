import { BOOKMARK_ILLUST, UNBOOKMARK_ILLUST } from '../constants/actionTypes';

const initState = {
  pendingIds: {},
  loaded: false,
};

export default function bookmarkIllust(state = initState, action) {
  switch (action.type) {
    case BOOKMARK_ILLUST.REQUEST:
    case UNBOOKMARK_ILLUST.REQUEST:
      return {
        ...state,
        pendingIds: { ...state.pendingIds, [action.payload.illustId]: true },
      };
    case BOOKMARK_ILLUST.SUCCESS:
    case UNBOOKMARK_ILLUST.SUCCESS:
      return {
        ...state,
        pendingIds: { ...state.pendingIds, [action.payload.illustId]: false },
        loaded: true,
        timestamp: action.payload.timestamp,
      };
    case BOOKMARK_ILLUST.FAILURE:
    case UNBOOKMARK_ILLUST.FAILURE:
      return {
        ...state,
        pendingIds: { ...state.pendingIds, [action.payload.illustId]: false },
        loaded: true,
      };
    default:
      return state;
  }
}
