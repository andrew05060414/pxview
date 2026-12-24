import { runSaga } from 'redux-saga';
import pixiv from '../../src/common/helpers/apiClient';
import entities from '../../src/common/reducers/entities';
import { handleFetchNovelDetail } from '../../src/common/sagas/novelDetail';
import { handleBookmarkNovel, handleUnbookmarkNovel } from '../../src/common/sagas/bookmarkNovel';
import { bookmarkNovel, unbookmarkNovel } from '../../src/common/actions/bookmarkNovel';
import { fetchNovelDetail } from '../../src/common/actions/novelDetail';
import { AUTH_LOGOUT } from '../../src/common/constants/actionTypes';
import { BOOKMARK_TYPES } from '../../src/common/constants';

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};

const novel = (value) => ({
  id: 7, visible: true, is_bookmarked: value, title: 'novel',
  user: { id: 10, name: 'author' },
});

test.each([true, false])('real saga response started before mutation cannot undo %s', async (value) => {
  let state = entities(undefined, {
    type: 'test/SEED',
    payload: { entities: { novels: { 7: novel(!value) } } },
  });
  const dispatch = (action) => { state = entities(state, action); };
  const env = { dispatch, getState: () => ({ entities: state }) };
  const old = deferred();
  const detail = jest.spyOn(pixiv, 'novelDetail')
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce({ novel: novel(!value) });
  const mutation = jest.spyOn(pixiv, value ? 'bookmarkNovel' : 'unbookmarkNovel')
    .mockResolvedValue({});
  try {
    const late = runSaga(env, handleFetchNovelDetail, fetchNovelDetail(7));
    const request = value ? bookmarkNovel(7, BOOKMARK_TYPES.PUBLIC, []) : unbookmarkNovel(7, []);
    dispatch(request);
    await runSaga(env, value ? handleBookmarkNovel : handleUnbookmarkNovel, request).toPromise();
    expect(state.novels[7].is_bookmarked).toBe(value);
    old.resolve({ novel: novel(!value) });
    await late.toPromise();
    expect(state.novels[7].is_bookmarked).toBe(value);
    await runSaga(env, handleFetchNovelDetail, fetchNovelDetail(7)).toPromise();
    expect(state.novels[7].is_bookmarked).toBe(!value);
  } finally {
    detail.mockRestore();
    mutation.mockRestore();
  }
});

test('old removal failure after account epoch changes cannot query new account or emit errors', async () => {
  let state = entities(undefined, {
    type: 'test/SEED',
    payload: { entities: { novels: { 7: novel(true) } } },
  });
  const dispatch = jest.fn((action) => { state = entities(state, action); });
  const env = { dispatch, getState: () => ({ entities: state }) };
  const old = deferred();
  const removal = jest.spyOn(pixiv, 'unbookmarkNovel').mockReturnValue(old.promise);
  const detail = jest.spyOn(pixiv, 'novelBookmarkDetail').mockResolvedValue({
    bookmark_detail: { is_bookmarked: false },
  });
  try {
    const request = unbookmarkNovel(7, []);
    state = entities(state, request);
    const task = runSaga(env, handleUnbookmarkNovel, request);
    state = entities(state, { type: AUTH_LOGOUT.SUCCESS });
    old.reject({ error: { message: 'old session' } });
    await task.toPromise();
    expect(detail).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  } finally {
    removal.mockRestore();
    detail.mockRestore();
  }
});

test('account epoch change while removal verification is pending drops its result', async () => {
  let state = entities(undefined, {
    type: 'test/SEED',
    payload: { entities: { novels: { 7: novel(true) } } },
  });
  const dispatch = jest.fn((action) => { state = entities(state, action); });
  const env = { dispatch, getState: () => ({ entities: state }) };
  const read = deferred();
  const started = deferred();
  const removal = jest.spyOn(pixiv, 'unbookmarkNovel')
    .mockRejectedValue({ error: { message: 'already removed' } });
  const detail = jest.spyOn(pixiv, 'novelBookmarkDetail').mockImplementation(() => {
    started.resolve();
    return read.promise;
  });
  try {
    const request = unbookmarkNovel(7, []);
    state = entities(state, request);
    const task = runSaga(env, handleUnbookmarkNovel, request);
    await started.promise;
    state = entities(state, { type: AUTH_LOGOUT.SUCCESS });
    read.resolve({ bookmark_detail: { is_bookmarked: false } });
    await task.toPromise();
    expect(dispatch).not.toHaveBeenCalled();
  } finally {
    removal.mockRestore();
    detail.mockRestore();
  }
});
