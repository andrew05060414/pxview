import React from 'react';
import { connect } from 'react-redux';
import IllustList from '../../../components/IllustList';
import { getBrowsingHistoryIllustsItems } from '../../../common/selectors';

// No listKey: a detail page that followed this list would start over whenever
// another work is viewed and added in front. There are no next pages to follow.
const BrowsingHistoryIllusts = ({ browsingHistoryIllusts, items }) => (
  <IllustList data={{ ...browsingHistoryIllusts, items }} />
);

export default connect((state, props) => {
  const { browsingHistoryIllusts } = state;
  return {
    browsingHistoryIllusts,
    items: getBrowsingHistoryIllustsItems(state, props),
  };
})(BrowsingHistoryIllusts);
