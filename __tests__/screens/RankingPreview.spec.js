import React from 'react';
import { RefreshControl } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import RankingPreview from '../../src/screens/Ranking/RankingPreview';
import { RANKING_FOR_UI } from '../../src/common/constants';

const mockFetchRanking = jest.fn();

jest.mock('react-redux', () => ({
  connect: () => (Component) => (props) =>
    (
      <Component
        {...props}
        fetchRanking={mockFetchRanking}
        clearRanking={() => {}}
        ranking={{ loaded: true, loading: false }}
        items={[{ id: 1 }]}
        windowWidth={390}
      />
    ),
}));

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({}),
  useScrollToTop: () => {},
}));

jest.mock('react-native-paper', () => ({
  useTheme: () => ({ colors: {} }),
  withTheme: (Component) => Component,
  Text: 'Text',
  Button: 'Button',
}));

jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  SafeAreaView: 'SafeAreaView',
}));

jest.mock('../../src/components/Localization', () => ({
  useLocalization: () => ({ i18n: {} }),
  connectLocalization: (Component) => (props) =>
    <Component {...props} i18n={{}} />,
}));

jest.mock(
  '../../src/components/withWindowWidth',
  () => (Component) => Component,
);
jest.mock(
  '../../src/screens/Ranking/NovelRankingPreview',
  () => 'NovelRankingPreview',
);
jest.mock('../../src/components/IllustItem', () => 'IllustItem');
jest.mock('../../src/components/PXTouchable', () => 'PXTouchable');
jest.mock('../../src/components/Loader', () => 'Loader');
jest.mock('../../src/common/selectors', () => ({}));
jest.mock('react-native-vector-icons/FontAwesome', () => 'FontAwesome');

describe('RankingPreview refresh', () => {
  beforeEach(() => {
    mockFetchRanking.mockClear();
    global.IS_REACT_ACT_ENVIRONMENT = true;
  });

  test('requests both populated horizontal rankings and stops refreshing', () => {
    let renderer;
    act(() => {
      renderer = TestRenderer.create(<RankingPreview />);
    });

    expect(mockFetchRanking).toHaveBeenCalledTimes(0);

    try {
      act(() => {
        renderer.root.findByType(RefreshControl).props.onRefresh();
      });

      expect(mockFetchRanking.mock.calls).toEqual([
        [RANKING_FOR_UI.DAILY_ILLUST, null, null, true],
        [RANKING_FOR_UI.DAILY_MANGA, null, null, true],
      ]);
      expect(renderer.root.findByType(RefreshControl).props.refreshing).toBe(
        false,
      );
    } finally {
      act(() => {
        renderer.unmount();
      });
    }
  });
});
