import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { createStore } from 'redux';
import { Provider } from 'react-redux';
import DetailInfoModal from '../../src/components/DetailInfoModal';
import Tags from '../../src/components/Tags';
import { SCREENS, SEARCH_TYPES } from '../../src/common/constants';

jest.mock('../../src/screens/Shared/IllustComments', () => () => null);
jest.mock('../../src/screens/Shared/NovelComments', () => () => null);
jest.mock('../../src/screens/Shared/NovelSeries', () => () => null);
jest.mock('../../src/screens/Shared/RelatedIllusts', () => () => null);
jest.mock('../../src/containers/FollowButtonContainer', () => () => null);
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Comp) => (props) => <Comp {...props} i18n={{}} />,
}));
jest.mock('../../src/components/PXThumbnail', () => () => null);
jest.mock('../../src/components/TagBottomSheet', () => () => null);
jest.mock('../../src/components/Tags', () => () => null);
jest.mock('react-native-htmlview', () => () => null);

const illust = {
  id: 1,
  title: 't',
  caption: '',
  create_date: '2026-11-25T00:00:00+00:00',
  tags: [{ name: 'tag' }],
  user: { id: 2, name: 'n', account: 'a', profile_image_urls: {} },
};
const novel = { ...illust, text_length: 500 };

describe('DetailInfoModal', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test.each([
    ['an illustration', illust, SEARCH_TYPES.ILLUST],
    ['a novel', novel, SEARCH_TYPES.NOVEL],
  ])('a tag of %s searches for works of that type', (_, item, searchType) => {
    const store = createStore(() => ({
      highlightTags: { items: [] },
      muteTags: { items: [] },
    }));
    const push = jest.fn();
    const modal = (visible) => (
      <Provider store={store}>
        <DetailInfoModal
          item={item}
          navigation={{ push }}
          route={{ key: 'route' }}
          visible={visible}
        />
      </Provider>
    );
    let tree;
    act(() => {
      tree = renderer.create(modal(false));
    });
    act(() => tree.update(modal(true)));
    act(() => tree.root.findByType(Tags).props.onPressTag('tag'));
    expect(push).toHaveBeenCalledWith(SCREENS.SearchResult, {
      word: 'tag',
      searchType,
    });
    act(() => tree.unmount());
  });
});
