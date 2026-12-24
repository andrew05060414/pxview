import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SEARCH_TYPES } from '../../src/common/constants';

jest.mock('react-redux', () => ({
  connect: () => (Component) => Component,
}));
jest.mock('react-native-paper', () => ({
  withTheme: (Component) => (props) =>
    <Component {...props} theme={{ colors: { background: '#fff' } }} />,
  useTheme: () => ({ colors: {} }),
  Button: 'PaperButton',
  Text: 'Text',
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({}),
  useScrollToTop: () => {},
}));
jest.mock('react-native-modal-datetime-picker', () => () => null);
jest.mock('react-native-vector-icons/FontAwesome', () => () => null);
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Component) => (props) =>
    <Component {...props} i18n={{}} />,
  useLocalization: () => ({ i18n: {} }),
}));
jest.mock('../../src/components/UserCover', () => () => null);
jest.mock('../../src/screens/Ranking/NovelRankingPreview', () => () => null);
jest.mock('../../src/screens/Ranking/RankingHorizontalList', () => () => null);
jest.mock('../../src/components/PXListItem', () => () => null);
jest.mock('../../src/components/SingleChoiceDialog', () => () => null);
jest.mock('../../src/components/TextInputDialog', () => () => null);
jest.mock(
  '../../src/components/SearchIllustsBookmarkRangesPickerDialog',
  () => () => null,
);
jest.mock(
  '../../src/components/SearchNovelsBookmarkRangesPickerDialog',
  () => () => null,
);

const render = (element) => {
  let tree;
  act(() => {
    tree = renderer.create(element);
  });
  return tree.root;
};

describe('screens whose main button is at the bottom', () => {
  test.each([
    [
      'search filter',
      () => require('../../src/screens/Shared/SearchFilterModal').default,
      { word: 'cat', searchType: SEARCH_TYPES.ILLUST, searchFilter: {} },
    ],
    [
      'custom search period',
      () =>
        require('../../src/screens/Shared/SearchFilterPeriodDateModal').default,
      { startDate: '2026-01-01', endDate: '2026-01-31' },
    ],
  ])('%s keeps it above the navigation bar', (_name, load, params) => {
    const Screen = load();
    const root = render(
      <Screen
        user={{}}
        navigation={{ addListener: () => () => {} }}
        route={{ key: 'route', params }}
      />,
    );
    // The SafeAreaView of react-native is an ordinary View on Android.
    const safeArea = root.findByType(SafeAreaView);
    expect(safeArea.props.edges).toContain('bottom');
    expect(safeArea.findAllByType('PaperButton')).toHaveLength(1);
  });
});

describe('tab screens leave the bottom to the tab bar', () => {
  test.each([
    ['my page', () => require('../../src/screens/MyPage/MyPage').default],
    [
      'ranking',
      () => require('../../src/screens/Ranking/RankingPreview').default,
    ],
  ])('%s', (_name, load) => {
    const Screen = load();
    const safeArea = render(<Screen />).findByType(SafeAreaView);
    expect(safeArea.props.edges).toEqual(['top', 'left', 'right']);
  });
});
