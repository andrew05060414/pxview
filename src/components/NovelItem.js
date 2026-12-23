import React, { Component } from 'react';
import { connect } from 'react-redux';
import NovelListViewItem from './NovelListViewItem';
import NovelGridViewItem from './NovelGridViewItem';
import { makeGetNovelItem } from '../common/selectors';

class NovelItem extends Component {
  shouldComponentUpdate(nextProps) {
    const {
      item: prevItem,
      index: prevIndex,
      isHighlight: prevIsHighlight,
      isMute: prevIsMute,
      isShowLikeCount: prevIsShowLikeCount,
      gridView: prevGridView,
      numColumns: prevNumColumns,
      windowWidth: prevWindowWidth,
    } = this.props;
    const {
      item,
      index,
      isHighlight,
      isMute,
      isShowLikeCount,
      gridView,
      numColumns,
      windowWidth,
    } = nextProps;
    // console.log(
    //   item.id,
    //   prevItem.is_bookmarked !== item.is_bookmarked ||
    //     prevItem.user.is_followed !== item.user.is_followed,
    // );
    return (
      prevItem.is_bookmarked !== item.is_bookmarked ||
      prevItem.user.is_followed !== item.user.is_followed ||
      prevIndex !== index || // onPressItem opens the item at this index
      prevIsHighlight !== isHighlight ||
      prevIsMute !== isMute ||
      prevIsShowLikeCount !== isShowLikeCount ||
      prevGridView !== gridView ||
      prevNumColumns !== numColumns ||
      prevWindowWidth !== windowWidth
    );
  }

  render() {
    const { gridView } = this.props;
    if (gridView) {
      return <NovelGridViewItem {...this.props} />;
    }
    return <NovelListViewItem {...this.props} />;
  }
}

export default connect(() => {
  const getNovelItem = makeGetNovelItem();
  return (state, props) => {
    const { highlightTags, muteTags, muteUsers, likeButtonSettings } = state;
    const item = getNovelItem(state, props);
    const { tags, user } = item;
    return {
      item,
      isHighlight: tags.some((t) => highlightTags.items.includes(t.name)),
      isMute:
        tags.some((t) => muteTags.items.includes(t.name)) ||
        muteUsers.items.some((m) => m.id === user.id),
      isShowLikeCount: likeButtonSettings.isShowLikeCount,
    };
  };
})(NovelItem);
