import RNFetchBlob from 'react-native-blob-util';
import { applyMiddleware, combineReducers, createStore } from 'redux';
import createSagaMiddleware from 'redux-saga';
import { call, put, select, delay } from 'redux-saga/effects';
import {
  handleClassifyBookmarks,
  watchAiClassify,
  normalizeClassificationResults,
  getAiSettings,
  getBookmarkItems,
  getClassificationsState,
} from '../../src/common/sagas/aiClassify';
import classifications from '../../src/common/reducers/classifications';
import {
  classifyStart,
  classifyStop,
  classifyBatch,
  classifyProgress,
  classifyFailure,
} from '../../src/common/actions/classifications';
import {
  sendChatRequest,
  buildClassificationMessages,
} from '../../src/common/helpers/llmClient';
import { AUTH_LOGIN, AUTH_LOGOUT } from '../../src/common/constants/actionTypes';
import en from '../../src/common/constants/strings/en.json';

describe('aiClassify saga', () => {
  const validAiSettings = {
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-test',
    model: 'gpt-4o-mini',
    maxBatchSize: 2,
  };

  const sampleBookmarks = {
    1: { id: '1', title: 'Work 1', tags: ['art'], userName: 'Artist 1' },
    2: { id: '2', title: 'Work 2', tags: ['story'], userName: 'Author 2' },
  };

  const sampleClassState = {
    categories: ['Cat A', 'Cat B'],
    items: {},
  };

  test('fails if AI settings are incomplete', () => {
    const gen = handleClassifyBookmarks();
    expect(gen.next().value).toEqual(select(getAiSettings));
    expect(gen.next({ baseUrl: '' }).value).toEqual(
      put(
        classifyFailure(
          'AI settings incomplete: Please configure API Base URL and API Key',
        ),
      ),
    );
    expect(gen.next().done).toBe(true);
  });

  test('fails if no bookmarks are available', () => {
    const gen = handleClassifyBookmarks();
    expect(gen.next().value).toEqual(select(getAiSettings));
    expect(gen.next(validAiSettings).value).toEqual(select(getBookmarkItems));
    expect(gen.next({}).value).toEqual(select(getClassificationsState));
    expect(gen.next(sampleClassState).value).toEqual(
      put(classifyFailure('No bookmarks available to classify')),
    );
    expect(gen.next().done).toBe(true);
  });

  test('succeeds immediately if all items are already classified', () => {
    const gen = handleClassifyBookmarks();
    expect(gen.next().value).toEqual(select(getAiSettings));
    expect(gen.next(validAiSettings).value).toEqual(select(getBookmarkItems));
    expect(gen.next(sampleBookmarks).value).toEqual(
      select(getClassificationsState),
    );
    expect(
      gen.next({
        categories: ['Cat A'],
        items: { 1: 'Cat A', 2: 'Cat A' },
      }).value,
    ).toEqual(
      put({
        type: 'PIXIV/CLASSIFICATIONS_CLASSIFY_SUCCESS',
        payload: { timestamp: expect.any(Number) },
      }),
    );
    expect(gen.next().done).toBe(true);
  });

  test('classifies unclassified items in batches', () => {
    const gen = handleClassifyBookmarks();
    expect(gen.next().value).toEqual(select(getAiSettings));
    expect(gen.next(validAiSettings).value).toEqual(select(getBookmarkItems));
    expect(gen.next(sampleBookmarks).value).toEqual(
      select(getClassificationsState),
    );

    const batch = [sampleBookmarks[1], sampleBookmarks[2]];
    const messages = buildClassificationMessages(
      batch,
      sampleClassState.categories,
    );

    // First batch call
    expect(gen.next(sampleClassState).value).toEqual(
      call(sendChatRequest, validAiSettings, messages),
    );

    const mockResponse = {
      choices: [
        {
          message: {
            content: JSON.stringify([
              { id: '1', category: 'Cat A' },
              { id: '2', category: 'Cat B' },
            ]),
          },
        },
      ],
    };

    expect(gen.next(mockResponse).value).toEqual(
      put(
        classifyBatch([
          { id: '1', category: 'Cat A' },
          { id: '2', category: 'Cat B' },
        ]),
      ),
    );

    expect(gen.next().value).toEqual(put(classifyProgress(2, 2)));
    expect(gen.next().value).toEqual(delay(300));
    expect(gen.next().value).toEqual(
      put({
        type: 'PIXIV/CLASSIFICATIONS_CLASSIFY_SUCCESS',
        payload: { timestamp: expect.any(Number) },
      }),
    );
    expect(gen.next().done).toBe(true);
  });

  test('separates same-id illust and novel classifications and drops ambiguous raw matches', () => {
    const illustItem = {
      id: '123',
      type: 'illust',
      title: 'Art 123',
      tags: [],
      userName: 'U1',
    };
    const novelItem = {
      id: '123',
      type: 'novel',
      title: 'Novel 123',
      tags: [],
      userName: 'U2',
    };
    const uniqueNovel = {
      id: '456',
      type: 'novel',
      title: 'Unique Novel',
      tags: [],
      userName: 'U3',
    };
    const normalized = normalizeClassificationResults(
      [
        { id: 'illust:123', category: '风景' },
        { id: 'novel:123', category: '恋爱' },
        { id: '456', category: '日常' },
        { id: '123', category: 'AmbiguousShouldBeIgnored' },
      ],
      [illustItem, novelItem, uniqueNovel],
    );
    expect(normalized).toEqual([
      { id: 'illust:123', category: '风景' },
      { id: 'novel:123', category: '恋爱' },
      { id: 'novel:456', category: '日常' },
    ]);
  });
});

describe('aiClassify watcher', () => {
  const bookmarks = (count) =>
    Object.fromEntries(
      Array.from({ length: count }, (_, i) => [
        `illust:${i + 1}`,
        { id: String(i + 1), type: 'illust', title: `Work ${i + 1}` },
      ]),
    );

  // Answers with a category for every item listed in the prompt.
  const classifyAll = (_method, _url, _headers, body) => {
    const [, { content }] = JSON.parse(body).messages;
    const results = content
      .split('\n')
      .map((line) => ({ id: line.split(' | ')[0], category: '其他' }));
    return Promise.resolve({
      info: () => ({ status: 200 }),
      text: () =>
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(results) } }],
        }),
    });
  };

  let task;
  const setup = ({ count, maxBatchSize, baseUrl = 'https://llm.test' }) => {
    const sagaMiddleware = createSagaMiddleware();
    const store = createStore(
      combineReducers({
        classifications,
        aiSettings: (state = {}) => state,
        bookmarkLibrary: (state = {}) => state,
      }),
      {
        aiSettings: { baseUrl, apiKey: 'k', maxBatchSize },
        bookmarkLibrary: { items: bookmarks(count) },
      },
      applyMiddleware(sagaMiddleware),
    );
    task = sagaMiddleware.run(watchAiClassify);
    return store;
  };

  beforeEach(() => {
    jest.useFakeTimers();
    RNFetchBlob.fetch.mockReset().mockImplementation(classifyAll);
  });

  afterEach(() => {
    task.cancel();
    jest.useRealTimers();
  });

  test('classifies every item when the batch size exceeds one prompt', async () => {
    const store = setup({ count: 200, maxBatchSize: 50 });
    store.dispatch(classifyStart());
    await jest.advanceTimersByTimeAsync(10000);

    const { items, progress, classifying } = store.getState().classifications;
    expect(Object.keys(items)).toHaveLength(200);
    expect(progress).toEqual({ done: 200, total: 200 });
    expect(classifying).toBe(false);
  });

  test('says why a public http address saved earlier is not used', async () => {
    const store = setup({ count: 2, baseUrl: 'http://llm.test' });
    store.dispatch(classifyStart());
    await jest.advanceTimersByTimeAsync(0);

    expect(RNFetchBlob.fetch).not.toHaveBeenCalled();
    expect(store.getState().classifications).toMatchObject({
      classifying: false,
      error: en.backendUrlNotAllowed,
    });
  });

  test.each([
    ['Stop', classifyStop(), 2],
    ['logout', { type: AUTH_LOGOUT.SUCCESS }, 0],
    ['login as another user', { type: AUTH_LOGIN.SUCCESS }, 0],
  ])(
    '%s ends the paid requests and allows a clean restart',
    async (_name, stopAction, keptItems) => {
      const store = setup({ count: 6, maxBatchSize: 2 });
      store.dispatch(classifyStart());
      await jest.advanceTimersByTimeAsync(0);

      // The second request is still waiting for its answer when stopped.
      let cancel;
      RNFetchBlob.fetch.mockImplementationOnce(() => {
        const request = new Promise((resolve, reject) => {
          cancel = jest.fn(() => reject(new Error('canceled')));
        });
        request.cancel = cancel;
        return request;
      });
      await jest.advanceTimersByTimeAsync(300);
      expect(RNFetchBlob.fetch).toHaveBeenCalledTimes(2);
      expect(cancel).not.toHaveBeenCalled();
      store.dispatch(stopAction);
      expect(cancel).toHaveBeenCalledTimes(1);
      const stopped = store.getState().classifications;
      await jest.advanceTimersByTimeAsync(10000);

      expect(RNFetchBlob.fetch).toHaveBeenCalledTimes(2);
      expect(store.getState().classifications).toBe(stopped);
      expect(stopped.classifying).toBe(false);
      expect(Object.keys(stopped.items)).toHaveLength(keptItems);

      const remaining = 6 - keptItems;
      store.dispatch(classifyStart());
      await jest.advanceTimersByTimeAsync(10000);
      expect(RNFetchBlob.fetch).toHaveBeenCalledTimes(2 + remaining / 2);
      expect(Object.keys(store.getState().classifications.items)).toHaveLength(6);
      expect(store.getState().classifications).toMatchObject({
        classifying: false,
        progress: { done: remaining, total: remaining },
      });
    },
  );
});
