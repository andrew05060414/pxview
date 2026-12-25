import rootReducer from '../../src/common/reducers';
import { BROWSING_HISTORY_ILLUSTS, BROWSING_HISTORY_NOVELS, READING_PROGRESS } from '../../src/common/constants/actionTypes';
import { bookProgress, readBookInfo } from '../../src/common/helpers/bookProgress';

// Same native boundary shim as accountSwitch.spec.js: the root reducer is
// under test, not the react-native-offline/NetInfo native implementation.
jest.mock('react-native-offline', () => ({
  reducer: (state = { isConnected: true }) => state,
  networkSaga: function* networkSaga() {},
}));
jest.mock('../../src/common/helpers/i18n', () => ({ getLanguage: () => 'en' }));

const write = (id, at, generation = 0) => ({
  type: READING_PROGRESS.SET,
  payload: { novelId: id, page: 1, block: 7, offset: 0.3 },
  meta: { generation, bookInfo: { tenths: 423, updatedAt: at, completed: false } },
});

describe('local novel reading metadata', () => {
  test('completion uses measured unrounded whole-work 97%, not a slider preview or rounded 97%', () => {
    expect(bookProgress(0, 1, 0.96999, false, true)).toEqual({ tenths: 969, completed: false });
    expect(bookProgress(0, 1, 0.97, false, true)).toEqual({ tenths: 970, completed: true });
    expect(bookProgress(0, 1, 1, false, false)).toEqual({ tenths: 999, completed: false });
    expect(bookProgress(0, 2, 1, true, true)).toEqual({ tenths: 500, completed: false });
    expect(bookProgress(1, 2, 1, true, true)).toEqual({ tenths: 1000, completed: true });
    expect(bookProgress(0, 1, null, false, false)).toBeNull();
  });

  test('only valid local scalar metadata is exposed', () => {
    const valid = { tenths: 423, updatedAt: 1, completed: false };
    expect(readBookInfo({ ...valid, title: 'untrusted fixture' })).toEqual(valid);
    expect(readBookInfo({ ...valid, tenths: '42.3%' })).toBeNull();
    expect(readBookInfo({ ...valid, tenths: 1000 })).toBeNull();
    expect(readBookInfo({ ...valid, tenths: 950, completed: true })).toBeNull();
    expect(readBookInfo({ tenths: null, completed: false, updatedAt: 1 })).not.toBeNull();
  });

  test('the oldest time loses both records, even for an older ID read again recently', () => {
    let state;
    for (let id = 1; id <= 500; id += 1) state = rootReducer(state, write(id, id));
    state = rootReducer(state, write(1, 900));
    state = rootReducer(state, write(501, 901));
    expect(Object.keys(state.readingProgress)).toHaveLength(500);
    expect(Object.keys(state.readingProgressInfo.byId)).toHaveLength(500);
    expect(state.readingProgress[1]).toEqual({ page: 1, block: 7, offset: 0.3 });
    expect(state.readingProgressInfo.byId[1].updatedAt).toBe(900);
    expect(state.readingProgress[2]).toBeUndefined();
    expect(state.readingProgressInfo.byId[2]).toBeUndefined();
  });

  test('only novel clear removes both stores; old callbacks cannot recreate cleared rows', () => {
    let state = rootReducer(undefined, write(7, 100));
    state = rootReducer(state, { type: BROWSING_HISTORY_ILLUSTS.CLEAR });
    expect(state.readingProgressInfo.byId[7].tenths).toBe(423);
    state = rootReducer(state, { type: BROWSING_HISTORY_NOVELS.CLEAR });
    expect(state.readingProgress).toEqual({});
    expect(state.readingProgressInfo.byId).toEqual({});
    expect(rootReducer(state, write(7, 101))).toBe(state);
    expect(rootReducer(state, { ...write(7, 101), type: READING_PROGRESS.EDIT })).toBe(state);
    expect(rootReducer(state, write(7, 102, 1)).readingProgressInfo.byId[7].updatedAt).toBe(102);
  });
});
