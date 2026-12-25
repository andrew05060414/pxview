import { BROWSING_HISTORY_NOVELS, READING_PROGRESS } from '../constants/actionTypes';
import { readBookInfo, validBookId } from '../helpers/bookProgress';

const initial = { generation: 0, byId: {} };

export default function readingProgressInfo(state = initial, action) {
  const id = action.payload?.novelId;
  switch (action.type) {
    case BROWSING_HISTORY_NOVELS.CLEAR:
      return { generation: state.generation + 1, byId: {} };
    case READING_PROGRESS.CLEAR: {
      if (!validBookId(id)) return state;
      const byId = { ...state.byId };
      delete byId[id];
      return { generation: state.generation + 1, singleReset: String(id), byId };
    }
    case READING_PROGRESS.SET:
    case READING_PROGRESS.EDIT: {
      const info = readBookInfo(action.meta?.bookInfo);
      if (!info || !validBookId(id)) return state;
      return { ...state, byId: { ...state.byId, [id]: info } };
    }
    default:
      return state;
  }
}
