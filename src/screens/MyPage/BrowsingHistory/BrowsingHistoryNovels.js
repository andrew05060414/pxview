import React from 'react';
import { connect } from 'react-redux';
import NovelList from '../../../components/NovelList';
import { getBrowsingHistoryNovelsItems } from '../../../common/selectors';

// No listKey: a detail page that followed this list would start over whenever
// another work is viewed and added in front. There are no next pages to follow.
const BrowsingHistoryNovels = ({ browsingHistoryNovels, items }) => (
  <NovelList data={{ ...browsingHistoryNovels, items }} />
);

export default connect((state, props) => {
  const { browsingHistoryNovels } = state;
  return {
    browsingHistoryNovels,
    items: getBrowsingHistoryNovelsItems(state, props),
  };
})(BrowsingHistoryNovels);
