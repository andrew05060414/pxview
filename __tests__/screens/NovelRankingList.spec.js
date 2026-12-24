import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import en from '../../src/common/constants/strings/en.json';
import { NOVEL_RANKING_LANGUAGES } from '../../src/common/constants';
import NovelRankingList from '../../src/screens/Ranking/NovelRankingList';

jest.mock('../../src/components/NovelList', () => 'NovelList');
jest.mock('../../src/components/NoResult', () => 'NoResult');
jest.mock('../../src/components/Localization', () => {
  const i18n = jest.requireActual('../../src/common/constants/strings/en.json');
  return {
    connectLocalization: (Component) => (props) =>
      <Component {...props} i18n={i18n} />,
  };
});
jest.mock('../../src/common/selectors', () => ({
  makeGetNovelRankingItems: () => () => [],
}));

const renderList = (options) => {
  const store = createStore(() => ({ ranking: {} }));
  let tree;
  act(() => {
    tree = renderer.create(
      <Provider store={store}>
        <NovelRankingList
          rankingMode="DAILY_FEMALE_NOVEL"
          options={options}
          route={{ key: 'ranking' }}
        />
      </Provider>,
    );
  });
  return tree.root.findByType('NovelList').props;
};

it('says so when the ranking has no novel in the chosen language', () => {
  const { renderEmpty } = renderList({
    language: NOVEL_RANKING_LANGUAGES.SIMPLIFIED_CHINESE,
  });
  expect(renderEmpty().props.text).toBe(en.rankingLanguageEmpty);
});

it.each([[null], [{ language: NOVEL_RANKING_LANGUAGES.ALL }]])(
  'does not blame a language with the options %j',
  (options) => {
    expect(renderList(options).renderEmpty).toBeUndefined();
  },
);
