import { READING_PROGRESS } from '../constants/actionTypes';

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
    case READING_PROGRESS.CLEAR:
      return {
        ...state,
        [action.payload.novelId]: undefined,
      };
    default:
      return state;
  }
}
