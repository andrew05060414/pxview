import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import { NOVEL_RANKING_LANGUAGES } from '../../src/common/constants';
import NovelRankingList from '../../src/screens/Ranking/NovelRankingList';

jest.mock('../../src/components/NovelList', () => 'NovelList');
jest.mock('../../src/common/selectors', () => ({
  makeGetNovelRankingItems: () => () => [],
}));

it.each([
  ['one page', NOVEL_RANKING_LANGUAGES.SIMPLIFIED_CHINESE, 1],
  ['as many pages as other lists', NOVEL_RANKING_LANGUAGES.ALL, undefined],
])('loads %s by itself with the language %s', (_name, language, limit) => {
  const store = createStore(() => ({ ranking: {} }));
  let tree;
  act(() => {
    tree = renderer.create(
      <Provider store={store}>
        <NovelRankingList
          rankingMode="DAILY_MALE_NOVEL"
          options={{ language }}
          route={{ key: 'ranking' }}
        />
      </Provider>,
    );
  });
  expect(tree.root.findByType('NovelList').props.maxAutoPages).toBe(limit);
  act(() => tree.unmount());
});
