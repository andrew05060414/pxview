import React, { Component } from 'react';
import { connect } from 'react-redux';
import NovelList from '../../components/NovelList';
import * as rankingActionCreators from '../../common/actions/ranking';
import { makeGetNovelRankingItems } from '../../common/selectors';
import { NOVEL_RANKING_LANGUAGES } from '../../common/constants';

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
    // The page before has usually loaded the first list.
    if (!ranking || (!ranking.loaded && !ranking.loading) || reload) {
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

  render() {
    const { ranking, items, listKey, options, renderHeader } = this.props;
    return (
      <NovelList
        data={{ ...ranking, items }}
        listKey={listKey}
        renderHeader={renderHeader}
        loadMoreItems={this.loadMoreItems}
        onRefresh={this.handleOnRefresh}
        // This filter looks up the language of every novel of a page.
        maxAutoPages={
          options?.language === NOVEL_RANKING_LANGUAGES.SIMPLIFIED_CHINESE
            ? 1
            : undefined
        }
      />
    );
  }
}

export default connect(() => {
  const getRankingItems = makeGetNovelRankingItems();
  return (state, props) => {
    const { ranking } = state;
    return {
      ranking: ranking[props.rankingMode],
      items: getRankingItems(state, props),
      listKey: `${props.route.key}-${props.rankingMode}`,
    };
  };
}, rankingActionCreators)(NovelRankingList);
