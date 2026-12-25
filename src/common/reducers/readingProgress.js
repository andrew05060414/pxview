import { BROWSING_HISTORY_NOVELS, READING_PROGRESS } from '../constants/actionTypes';

export default function readingProgress(state = {}, action) {
  switch (action.type) {
    case READING_PROGRESS.SET: {
      const { novelId, page, block, offset } = action.payload;
      return {
        ...state,
        // Only the page when it is at its top, as in older versions.
        [novelId]: block || offset ? { page, block, offset } : { page },
      };
    }
    case BROWSING_HISTORY_NOVELS.CLEAR:
      return {};
    case READING_PROGRESS.CLEAR: {
      const next = { ...state };
      delete next[action.payload.novelId];
      return next;
    }
    default:
      return state;
  }
}
