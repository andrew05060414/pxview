import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Modal, RefreshControl } from 'react-native';
import { Provider } from 'react-redux';
import { createStore } from 'redux';

// react-redux only notifies nested connected components as it does in the app
// if it detects React Native.
jest.mock('react-redux', () => {
  Object.defineProperty(navigator, 'product', { value: 'ReactNative' });
  return jest.requireActual('react-redux');
});
jest.mock('react-native-paper', () => {
  const theme = { colors: { background: '#000000', text: '#ffffff' } };
  return {
    useTheme: () => theme,
    withTheme: (Component) => (props) => <Component {...props} theme={theme} />,
    Divider: 'Divider',
    Text: 'Text',
  };
});
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ push: jest.fn() }),
}));
jest.mock('react-native-offline', () => ({ reducer: (state = {}) => state }));
jest.mock('../../src/common/helpers/i18n', () => ({ getLanguage: () => 'en' }));
jest.mock('../../src/common/helpers/apiClient', () => ({}));
jest.mock('../../src/components/Localization', () => {
  const i18n = jest.requireActual('../../src/common/constants/strings/en.json');
  return {
    connectLocalization: (Component) => (props) =>
      <Component {...props} i18n={i18n} />,
  };
});
jest.mock('../../src/components/NovelItem', () => 'NovelItem');
jest.mock('../../src/screens/Ranking/PastRanking', () => 'PastRanking');
// Only shows the ranking for men, which has the language filter.
jest.mock(
  '../../src/components/PXTabView',
  () =>
    ({ navigationState, renderScene }) => {
      const scene = renderScene({ route: navigationState.routes[1] });
      return <scene.type active>{scene.props.children}</scene.type>;
    },
);

import en from '../../src/common/constants/strings/en.json';
import rootReducer from '../../src/common/reducers';
import { fetchRankingSuccess } from '../../src/common/actions/ranking';
import { getPreferredNovelRankingLanguage } from '../../src/common/reducers/novelRankingSettings';
import {
  NOVEL_RANKING_LANGUAGES,
  RANKING_FOR_UI,
} from '../../src/common/constants';
import NovelRanking from '../../src/screens/Ranking/NovelRanking';

describe('language filter of the novel ranking', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('keeps its sheet open when the first page arrives', () => {
    const store = createStore(rootReducer);
    let tree;
    act(() => {
      tree = renderer.create(
        <Provider store={store}>
          <NovelRanking
            navigation={{ setOptions: () => {} }}
            route={{ params: { rankingType: 'novel' } }}
          />
        </Provider>,
      );
    });
    const receiveFirstPage = () =>
      act(() => {
        store.dispatch(
          fetchRankingSuccess({}, [], RANKING_FOR_UI.DAILY_MALE_NOVEL, null),
        );
      });
    const finishAnimation = () => act(() => jest.advanceTimersByTime(1000));
    const press = (label) => {
      const [button] = tree.root.findAll(
        ({ props }) => props.onPress && props.accessibilityLabel === label,
      );
      act(() => button.props.onPress());
      finishAnimation();
    };
    const filter = `${en.rankingLanguageFilter}: ${en.rankingLanguageSimplifiedChinese}`;
    const isSheetOpen = () => tree.root.findByType(Modal).props.visible;

    press(filter);
    expect(isSheetOpen()).toBe(true);
    receiveFirstPage();
    expect(isSheetOpen()).toBe(true);
    act(() => tree.root.findByType(Modal).props.onRequestClose());
    finishAnimation();
    expect(isSheetOpen()).toBe(false);

    act(() => tree.root.findByType(RefreshControl).props.onRefresh());
    expect(tree.root.findByType(RefreshControl).props.refreshing).toBe(true);
    press(filter);
    receiveFirstPage();
    expect(tree.root.findByType(RefreshControl).props.refreshing).toBe(false);
    expect(isSheetOpen()).toBe(true);

    press(en.rankingLanguageAll);
    expect(isSheetOpen()).toBe(false);
    expect(getPreferredNovelRankingLanguage(store.getState())).toBe(
      NOVEL_RANKING_LANGUAGES.ALL,
    );

    press(`${en.rankingLanguageFilter}: ${en.rankingLanguageAll}`);
    press('日本語');
    expect(getPreferredNovelRankingLanguage(store.getState())).toBe('ja');
    press(`${en.rankingLanguageFilter}: 日本語`);
    expect(isSheetOpen()).toBe(true);
    act(() => tree.unmount());
  });
});
