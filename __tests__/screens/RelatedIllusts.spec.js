import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { FlatList } from 'react-native';
import RelatedIllusts from '../../src/screens/Shared/RelatedIllusts';

const mockFetchRelatedIllusts = jest.fn();

jest.mock('react-redux', () => ({
  connect: () => (Component) => (props) =>
    (
      <Component
        {...props}
        illustId={7}
        listKey="related-7"
        fetchRelatedIllusts={mockFetchRelatedIllusts}
        clearRelatedIllusts={() => {}}
        relatedIllusts={{
          loaded: true,
          loading: false,
          refreshing: false,
          items: [1],
          nextUrl: 'related-page-2',
        }}
        items={[{ id: 1 }]}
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

jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Component) => (props) =>
    <Component {...props} i18n={{}} />,
}));

jest.mock('../../src/components/IllustItem', () => 'IllustItem');
jest.mock('../../src/components/ViewMoreButton', () => 'ViewMoreButton');
jest.mock('../../src/common/selectors', () => ({}));

describe('RelatedIllusts', () => {
  test('loads the next page at the end of the full list', () => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    let renderer;
    act(() => {
      renderer = TestRenderer.create(<RelatedIllusts />);
    });

    try {
      const { onEndReached } = renderer.root.findByType(FlatList).props;
      expect(onEndReached).toEqual(expect.any(Function));
      act(() => {
        onEndReached();
      });

      expect(mockFetchRelatedIllusts.mock.calls).toEqual([
        [7, null, 'related-page-2'],
      ]);
    } finally {
      act(() => {
        renderer.unmount();
      });
    }
  });
});
