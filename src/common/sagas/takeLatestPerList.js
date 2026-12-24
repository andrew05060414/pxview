import { call, cancel, fork, take } from 'redux-saga/effects';

function* watchLatestPerList(pattern, worker, getListKey) {
  // Only holds running requests: list keys are not bounded.
  const running = {};

  function* run(key, action) {
    try {
      yield call(worker, action);
    } finally {
      delete running[key];
    }
  }

  while (true) {
    const action = yield take(pattern);
    const key = getListKey(action.payload);
    const isLoadMore = !!action.payload.nextUrl;
    const current = running[key];
    // A load-more that arrives while a first page is loading continues the
    // list that page is about to replace, so it is dropped.
    if (!current || current.isLoadMore || !isLoadMore) {
      if (current) {
        yield cancel(current.task);
      }
      const task = yield fork(run, key, action);
      if (task.isRunning()) {
        running[key] = { task, isLoadMore };
      }
    }
  }
}

/**
 * takeLatest for list requests, applied to each list separately: a late
 * response for the previous filter must not be appended to the new results,
 * and lists on other screens must not be cancelled.
 *
 * getListKey must return the key the reducer stores the list under. It can be
 * left out when the reducer holds a single list. A cancelled request reports
 * nothing: `loading` belongs to the request that replaced it.
 */
export default function takeLatestPerList(
  pattern,
  worker,
  getListKey = () => 'list',
) {
  return fork(watchLatestPerList, pattern, worker, getListKey);
}
