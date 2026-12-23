import { BOOKMARK_NOVEL, UNBOOKMARK_NOVEL } from '../constants/actionTypes';

const initState = {
  pendingIds: {},
  loaded: false,
};

export default function bookmarkNovel(state = initState, action) {
  switch (action.type) {
    case BOOKMARK_NOVEL.REQUEST:
    case UNBOOKMARK_NOVEL.REQUEST:
      return {
        ...state,
        pendingIds: { ...state.pendingIds, [action.payload.novelId]: true },
      };
    case BOOKMARK_NOVEL.SUCCESS:
    case UNBOOKMARK_NOVEL.SUCCESS:
      return {
        ...state,
        pendingIds: { ...state.pendingIds, [action.payload.novelId]: false },
        loaded: true,
        timestamp: action.payload.timestamp,
      };
    case BOOKMARK_NOVEL.FAILURE:
    case UNBOOKMARK_NOVEL.FAILURE:
      return {
        ...state,
        pendingIds: { ...state.pendingIds, [action.payload.novelId]: false },
        loaded: true,
      };
    default:
      return state;
  }
}
