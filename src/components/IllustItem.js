import React, { Component } from 'react';
import { View, StyleSheet } from 'react-native';
import { PropTypes } from 'prop-types';
import { connect } from 'react-redux';
import { MD2DarkTheme as DarkTheme } from 'react-native-paper';
import PXTouchable from './PXTouchable';
import PXImage from './PXImage';
import OverlayImagePages from './OverlayImagePages';
import OverlayUgoiraIndicator from './OverlayUgoiraIndicator';
import OverlayBookmarkIllustButton from './OverlayBookmarkIllustButton';
import OverlayMutedIndicator from './OverlayMutedIndicator';
import { makeGetIllustItem } from '../common/selectors';
import { globalStyleVariables } from '../styles';

const HIGHLIGHT_BORDER_WIDTH = 3;
const styles = StyleSheet.create({
  highlight: {
    borderWidth: HIGHLIGHT_BORDER_WIDTH,
    borderColor: globalStyleVariables.HIGHLIGHT_COLOR,
  },
});

class IllustItem extends Component {
  static propTypes = {
    item: PropTypes.object.isRequired,
    index: PropTypes.number.isRequired,
    numColumns: PropTypes.number.isRequired,
    onPressItem: PropTypes.func.isRequired,
    parentContainerMargin: PropTypes.number,
    containerStyle: PropTypes.any,
    imageStyle: PropTypes.any,
    isHighlight: PropTypes.bool,
    isMute: PropTypes.bool,
  };

  static defaultProps = {
    parentContainerMargin: 0,
    containerStyle: {},
    imageStyle: {},
    isHighlight: false,
    isMute: false,
  };

  shouldComponentUpdate(nextProps) {
    const {
      item: prevItem,
      index: prevIndex,
      isHighlight: prevIsHighlight,
      isMute: prevIsMute,
      isShowLikeCount: prevIsShowLikeCount,
      numColumns: prevNumColumns,
      windowWidth: prevWindowWidth,
      parentContainerMargin: prevParentContainerMargin,
    } = this.props;
    const {
      item,
      index,
      isHighlight,
      isMute,
      isShowLikeCount,
      numColumns,
      windowWidth,
      parentContainerMargin,
    } = nextProps;
    // console.log(item.id, (prevItem.is_bookmarked !== item.is_bookmarked) || (prevItem.user.is_followed !== item.user.is_followed));
    return (
      prevItem.is_bookmarked !== item.is_bookmarked ||
      prevItem.user.is_followed !== item.user.is_followed ||
      prevIndex !== index || // onPressItem opens the item at this index
      prevIsHighlight !== isHighlight ||
      prevIsMute !== isMute ||
      prevIsShowLikeCount !== isShowLikeCount ||
      prevNumColumns !== numColumns ||
      prevWindowWidth !== windowWidth ||
      prevParentContainerMargin !== parentContainerMargin
    );
  }

  render() {
    const {
      item,
      index,
      numColumns,
      onPressItem,
      parentContainerMargin,
      containerStyle,
      imageStyle,
      isHighlight,
      isMute,
      hideBookmarkButton,
      isShowLikeCount,
      windowWidth,
    } = this.props;
    const currentWindowWidth =
      windowWidth || globalStyleVariables.getWindowWidth();
    const imageWidthOffset = isHighlight ? HIGHLIGHT_BORDER_WIDTH * 2 + 1 : 1;
    const cellSize =
      (currentWindowWidth - parentContainerMargin * 2) / numColumns - 1;
    const imageSize =
      (currentWindowWidth - parentContainerMargin * 2) / numColumns -
      imageWidthOffset;
    return (
      <PXTouchable
        style={[
          {
            marginRight: index % numColumns < numColumns - 1 ? 1 : 0,
            marginBottom: 1,
            backgroundColor: (DarkTheme && DarkTheme.colors && DarkTheme.colors.surface) || '#121212',
            width: cellSize,
            height: cellSize,
          },
          containerStyle,
          isHighlight && styles.highlight,
        ]}
        onPress={onPressItem}
        disabled={isMute}
      >
        {isMute ? (
          <OverlayMutedIndicator />
        ) : (
          <View>
            <PXImage
              uri={item.image_urls.square_medium}
              style={[
                {
                  resizeMode: 'cover',
                  width: imageSize,
                  height: imageSize,
                },
                imageStyle,
              ]}
            />
            {!hideBookmarkButton && (
              <OverlayBookmarkIllustButton
                item={item}
                isShowLikeCount={isShowLikeCount}
              />
            )}
          </View>
        )}
        {item.meta_pages && item.meta_pages.length ? (
          <OverlayImagePages total={item.meta_pages.length} />
        ) : null}
        {item.type === 'ugoira' && <OverlayUgoiraIndicator />}
      </PXTouchable>
    );
  }
}

export default connect(() => {
  const getIllustItem = makeGetIllustItem();
  return (state, props) => {
    const { highlightTags, muteTags, muteUsers, likeButtonSettings } = state;
    const item = getIllustItem(state, props);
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
})(IllustItem);
