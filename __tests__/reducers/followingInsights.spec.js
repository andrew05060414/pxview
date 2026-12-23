import { combineReducers, createStore } from 'redux';
import { persistReducer, persistStore } from 'redux-persist';
import autoMergeLevel2 from 'redux-persist/lib/stateReconciler/autoMergeLevel2';
import reducer from '../../src/common/reducers/followingInsights';
import classifications from '../../src/common/reducers/classifications';
import {
  syncFollowingInsightsStart,
  syncFollowingInsightsCancel,
  syncFollowingInsightsStop,
  syncFollowingInsightsProgress,
  syncFollowingInsightsBatch,
  syncFollowingInsightsSuccess,
  syncFollowingInsightsFailure,
  clearFollowingInsights,
} from '../../src/common/actions/followingInsights';
import { classifyStart } from '../../src/common/actions/classifications';

describe('followingInsights reducer', () => {
  const initial = reducer(undefined, { type: 'INIT' });

  test('initial state structure', () => {
    expect(initial).toEqual({
      syncing: false,
      cancelRequested: false,
      progress: { pagesDone: 0, authorsSynced: 0 },
      lastSyncedAt: null,
      error: null,
      authors: {},
    });
  });

  test('sync lifecycle: start -> progress -> batch -> success', () => {
    let state = reducer(initial, syncFollowingInsightsStart());
    expect(state.syncing).toBe(true);
    expect(state.progress.pagesDone).toBe(0);

    state = reducer(state, syncFollowingInsightsProgress(1, 10));
    expect(state.progress.pagesDone).toBe(1);
    expect(state.progress.authorsSynced).toBe(10);

    state = reducer(
      state,
      syncFollowingInsightsBatch([{ id: 'u1', name: 'User 1' }]),
    );
    expect(state.authors.u1).toEqual({ id: 'u1', name: 'User 1' });

    state = reducer(state, syncFollowingInsightsSuccess());
    expect(state.syncing).toBe(false);
    expect(typeof state.lastSyncedAt).toBe('number');
  });

  test('handles cancel, stop, failure, and clear', () => {
    let state = reducer(initial, syncFollowingInsightsCancel());
    expect(state.cancelRequested).toBe(true);

    state = reducer(state, syncFollowingInsightsStop());
    expect(state.syncing).toBe(false);
    expect(state.cancelRequested).toBe(false);

    state = reducer(state, syncFollowingInsightsFailure('Network Error'));
    expect(state.syncing).toBe(false);
    expect(state.error).toBe('Network Error');

    state = reducer(state, clearFollowingInsights());
    expect(state).toEqual(initial);
  });

  test('a sync interrupted by an app restart can be started again', async () => {
    const authors = { 1: { id: '1', name: 'User 1' } };
    const persisted = {
      followingInsights: reducer(
        reducer({ ...initial, authors }, syncFollowingInsightsStart()),
        syncFollowingInsightsCancel(),
      ),
      classifications: classifications(undefined, classifyStart()),
    };
    const stored = JSON.stringify(
      Object.fromEntries(
        Object.entries(persisted).map(([key, slice]) => [
          key,
          JSON.stringify(slice),
        ]),
      ),
    );
    const store = createStore(
      persistReducer(
        {
          key: 'root',
          timeout: 0,
          stateReconciler: autoMergeLevel2,
          storage: {
            getItem: async () => stored,
            setItem: async () => {},
            removeItem: async () => {},
          },
        },
        combineReducers({ followingInsights: reducer, classifications }),
      ),
    );
    await new Promise((resolve) => {
      persistStore(store, null, resolve);
    });

    const state = store.getState();
    expect(state.followingInsights).toMatchObject({
      syncing: false,
      cancelRequested: false,
      authors,
    });
    expect(state.classifications.classifying).toBe(false);
  });
});
