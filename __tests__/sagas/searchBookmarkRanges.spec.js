import { applyMiddleware, legacy_createStore as createStore } from 'redux';
import createSagaMiddleware from 'redux-saga';
import pixiv from '../../src/common/helpers/apiClient';
import { fetchSearchIllustsBookmarkRanges } from '../../src/common/actions/searchIllustsBookmarkRanges';
import { fetchSearchNovelsBookmarkRanges } from '../../src/common/actions/searchNovelsBookmarkRanges';
import illustRanges from '../../src/common/reducers/searchIllustsBookmarkRanges';
import novelRanges from '../../src/common/reducers/searchNovelsBookmarkRanges';
import { watchFetchSearchIllustsBookmarkRanges } from '../../src/common/sagas/searchIllustsBookmarkRanges';
import { watchFetchSearchNovelsBookmarkRanges } from '../../src/common/sagas/searchNovelsBookmarkRanges';

jest.mock('../../src/common/helpers/apiClient', () => ({
  __esModule: true,
  default: {
    searchIllustBookmarkRanges: jest.fn(),
    searchNovelBookmarkRanges: jest.fn(),
  },
}));

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe.each([
  [
    'illust',
    illustRanges,
    watchFetchSearchIllustsBookmarkRanges,
    fetchSearchIllustsBookmarkRanges,
    'searchIllustBookmarkRanges',
  ],
  [
    'novel',
    novelRanges,
    watchFetchSearchNovelsBookmarkRanges,
    fetchSearchNovelsBookmarkRanges,
    'searchNovelBookmarkRanges',
  ],
])('%s like ranges', (name, reducer, watcher, fetchRanges, method) => {
  test('ignore a late answer for the previous filter', async () => {
    const answers = [];
    pixiv[method].mockImplementation(
      () => new Promise((resolve) => answers.push(resolve)),
    );
    const saga = createSagaMiddleware();
    const store = createStore(reducer, applyMiddleware(saga));
    saga.run(watcher);

    store.dispatch(fetchRanges('key', 'cat', { search_target: 'old' }));
    store.dispatch(fetchRanges('key', 'cat', { search_target: 'new' }));
    answers[1]({ bookmark_ranges: ['new'] });
    await flush();
    answers[0]({ bookmark_ranges: ['old'] });
    await flush();

    expect(store.getState().key).toMatchObject({
      loading: false,
      items: ['new'],
    });
  });
});
