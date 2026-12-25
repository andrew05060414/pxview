import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Provider } from 'react-redux';
import { applyMiddleware, createStore } from 'redux';
import createSagaMiddleware from 'redux-saga';

// react-redux only notifies nested connected components as it does in the app
// if it detects React Native.
jest.mock('react-redux', () => {
  Object.defineProperty(navigator, 'product', { value: 'ReactNative' });
  return jest.requireActual('react-redux');
});
jest.mock('react-native-paper', () => ({ Text: 'Text' }));
jest.mock('react-native-vector-icons/FontAwesome', () => 'FontAwesome');
jest.mock('react-native-offline', () => ({ reducer: (state = {}) => state }));
jest.mock('../../src/common/helpers/i18n', () => ({ getLanguage: () => 'en' }));
// The Pixiv API.
jest.mock('../../src/common/helpers/apiClient', () => ({
  novelRanking: jest.fn(),
  novelRankingByLanguage: jest.fn(),
  requestUrl: jest.fn(),
}));
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Component) => (props) =>
    <Component {...props} i18n={{}} />,
}));
jest.mock('../../src/components/NovelList', () => 'NovelList');
jest.mock('../../src/components/NoResult', () => 'NoResult');
jest.mock('../../src/components/PXTouchable', () => 'PXTouchable');
jest.mock('../../src/components/ViewMoreButton', () => 'ViewMoreButton');

import pixiv from '../../src/common/helpers/apiClient';
import rootReducer from '../../src/common/reducers';
import { watchFetchRanking } from '../../src/common/sagas/ranking';
import {
  NOVEL_RANKING_LANGUAGES,
  RANKING_FOR_UI,
} from '../../src/common/constants';
import NovelRankingList from '../../src/screens/Ranking/NovelRankingList';
import NovelRankingPreview from '../../src/screens/Ranking/NovelRankingPreview';

const { ALL, SIMPLIFIED_CHINESE } = NOVEL_RANKING_LANGUAGES;
const APP_PAGE_2 = 'https://app-api.pixiv.net/v1/novel/ranking?offset=30';

const novel = (id) => ({
  id,
  visible: true,
  title: `novel-${id}`,
  tags: [],
  user: { id: 10, name: 'author' },
});

describe('novel ranking opened from its preview', () => {
  let store;
  let task;
  let tree;

  const App = ({ language }) => (
    <Provider store={store}>
      <NovelRankingPreview
        rankingMode={RANKING_FOR_UI.DAILY_NOVEL}
        theme={{ colors: {} }}
        navigation={{}}
      />
      {language && (
        <NovelRankingList
          rankingMode={RANKING_FOR_UI.DAILY_NOVEL}
          reload={false}
          options={{ language }}
          route={{ key: '1' }}
        />
      )}
    </Provider>
  );
  // Also waits for the answers that have arrived.
  const show = (language) =>
    act(async () => {
      if (tree) {
        tree.update(<App language={language} />);
      } else {
        tree = renderer.create(<App language={language} />);
      }
    });
  const ranking = () => tree.root.findAllByType('NovelList')[1].props;
  const shownIds = () => ranking().data.items.map(({ id }) => id);

  beforeEach(() => {
    // In the app, 80001 and 80002 are ranked above the Chinese novels.
    pixiv.novelRanking.mockReset().mockImplementation(async ({ date }) =>
      date
        ? { novels: [73, 74].map(novel) }
        : { novels: [80001, 80002].map(novel), next_url: APP_PAGE_2 },
    );
    pixiv.requestUrl
      .mockReset()
      .mockResolvedValue({ novels: [novel(80003)], next_url: null });
    pixiv.novelRankingByLanguage
      .mockReset()
      .mockImplementation(async ({ page }) => ({
        rankingDate: '2026-12-23',
        ranking: [{ novelId: String(72 + page), rank: page }],
      }));
    const sagaMiddleware = createSagaMiddleware();
    store = createStore(rootReducer, applyMiddleware(sagaMiddleware));
    task = sagaMiddleware.run(watchFetchRanking);
    tree = undefined;
  });

  afterEach(() => {
    act(() => tree.unmount());
    task.cancel();
  });

  it('loads the chosen language instead of the unfiltered preview, also on the next page', async () => {
    await show();
    await show(SIMPLIFIED_CHINESE);
    expect(shownIds()).toEqual([73]);

    await act(async () => ranking().loadMoreItems());
    expect(shownIds()).toEqual([73, 74]);
    expect(
      pixiv.novelRankingByLanguage.mock.calls.map(([{ page }]) => page),
    ).toEqual([1, 2]);
  });

  it('ignores the late answers of the preview and of the language before', async () => {
    let answerPreview;
    let answerChinese;
    pixiv.novelRanking.mockReturnValueOnce(
      new Promise((resolve) => {
        answerPreview = resolve;
      }),
    );
    pixiv.novelRankingByLanguage.mockReturnValueOnce(
      new Promise((resolve) => {
        answerChinese = resolve;
      }),
    );
    await show();
    await show(SIMPLIFIED_CHINESE);
    await show('ja');
    await act(async () => {
      answerPreview({ novels: [novel(80001)], next_url: APP_PAGE_2 });
      answerChinese({
        rankingDate: '2026-12-23',
        ranking: [{ novelId: '74', rank: 2 }],
      });
    });
    expect(shownIds()).toEqual([73]);
    expect(
      pixiv.novelRankingByLanguage.mock.calls.map(([{ workLang }]) => workLang),
    ).toEqual(['zh-cn', 'ja']);

    await act(async () => ranking().loadMoreItems());
    expect(shownIds()).toEqual([73, 74]);
  });

  it('continues the preview when all languages are chosen', async () => {
    await show();
    await show(ALL);
    expect(shownIds()).toEqual([80001, 80002]);
    expect(pixiv.novelRanking).toHaveBeenCalledTimes(1);

    await act(async () => ranking().loadMoreItems());
    expect(shownIds()).toEqual([80001, 80002, 80003]);
    expect(pixiv.requestUrl.mock.calls).toEqual([[APP_PAGE_2]]);
  });
});
