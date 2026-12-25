import React, { Component } from 'react';
import { connect } from 'react-redux';
import NovelList from '../../components/NovelList';
import NoResult from '../../components/NoResult';
import { connectLocalization } from '../../components/Localization';
import * as rankingActionCreators from '../../common/actions/ranking';
import { makeGetNovelRankingItems } from '../../common/selectors';
import { NOVEL_RANKING_LANGUAGES } from '../../common/constants';

// A list without a language, as the preview loads it, has all languages.
const getLanguage = (options) =>
  options?.language ?? NOVEL_RANKING_LANGUAGES.ALL;

class NovelRankingList extends Component {
  static defaultProps = {
    reload: true,
  };

  componentDidMount() {
    const {
      ranking,
      rankingMode,
      reload,
      options,
      fetchRanking,
      clearRanking,
    } = this.props;
    // The page before has usually loaded the first list, but not always in the
    // chosen language.
    if (
      !ranking ||
      (!ranking.loaded && !ranking.loading) ||
      getLanguage(ranking.options) !== getLanguage(options) ||
      reload
    ) {
      clearRanking(rankingMode);
      fetchRanking(rankingMode, options);
    }
  }

  componentDidUpdate(prevProps) {
    const { options, rankingMode, fetchRanking, clearRanking } = this.props;
    const { options: prevOptions } = prevProps;
    if (
      options &&
      (!prevOptions ||
        options.mode !== prevOptions.mode ||
        options.date !== prevOptions.date ||
        options.language !== prevOptions.language)
    ) {
      clearRanking(rankingMode);
      fetchRanking(rankingMode, options);
    }
  }

  loadMoreItems = () => {
    const {
      ranking: { nextUrl, loading },
      rankingMode,
      options,
      fetchRanking,
    } = this.props;
    if (!loading && nextUrl) {
      fetchRanking(rankingMode, options, nextUrl);
    }
  };

  handleOnRefresh = () => {
    const { rankingMode, options, fetchRanking, clearRanking } = this.props;
    clearRanking(rankingMode);
    fetchRanking(rankingMode, options, null, true);
  };

  renderEmpty = () => {
    const { i18n } = this.props;
    return <NoResult text={i18n.rankingLanguageEmpty} />;
  };

  render() {
    const { ranking, items, listKey, options, renderHeader } = this.props;
    const isFiltered = getLanguage(options) !== NOVEL_RANKING_LANGUAGES.ALL;
    return (
      <NovelList
        data={{ ...ranking, items }}
        listKey={listKey}
        renderHeader={renderHeader}
        loadMoreItems={this.loadMoreItems}
        onRefresh={this.handleOnRefresh}
        renderEmpty={isFiltered ? this.renderEmpty : undefined}
        // A page of a filtered ranking takes many requests.
        maxAutoPages={isFiltered ? 1 : undefined}
      />
    );
  }
}

export default connectLocalization(
  connect(() => {
    const getRankingItems = makeGetNovelRankingItems();
    return (state, props) => {
      const { ranking } = state;
      return {
        ranking: ranking[props.rankingMode],
        items: getRankingItems(state, props),
        listKey: `${props.route.key}-${props.rankingMode}`,
      };
    };
  }, rankingActionCreators)(NovelRankingList),
);
