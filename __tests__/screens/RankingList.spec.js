import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { RefreshControl } from 'react-native';
import RankingList from '../../src/screens/Ranking/RankingList';
import { RANKING_FOR_UI } from '../../src/common/constants';

const mockFetchRanking = jest.fn();

jest.mock('react-redux', () => ({
  connect: () => (Component) => (props) =>
    (
      <Component
        {...props}
        fetchRanking={mockFetchRanking}
        clearRanking={() => {}}
        ranking={{ loaded: true, loading: false, refreshing: false }}
        items={[]}
      />
    ),
}));

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({}),
}));

jest.mock('react-native-paper', () => ({
  useTheme: () => ({ colors: {} }),
  withTheme: (Component) => Component,
}));

jest.mock('../../src/components/IllustItem', () => 'IllustItem');
jest.mock('../../src/common/selectors', () => ({}));

describe('RankingList refresh', () => {
  beforeEach(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
  });

  test.each([RANKING_FOR_UI.PAST_ILLUST, RANKING_FOR_UI.PAST_MANGA])(
    'keeps the chosen date and mode (%s)',
    (rankingMode) => {
      const options = { date: '2020-01-01', mode: 'week' };
      let renderer;
      act(() => {
        renderer = TestRenderer.create(
          <RankingList rankingMode={rankingMode} options={options} />,
        );
      });
      mockFetchRanking.mockClear();

      try {
        act(() => {
          renderer.root.findByType(RefreshControl).props.onRefresh();
        });

        expect(mockFetchRanking.mock.calls).toEqual([
          [rankingMode, options, null, true],
        ]);
      } finally {
        act(() => {
          renderer.unmount();
        });
      }
    },
  );
});
