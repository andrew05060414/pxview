import React, { Component } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { connect } from 'react-redux';
import { Button, withTheme } from 'react-native-paper';
import { READING_PROGRESS } from '../common/constants/actionTypes';
import { displayPercent, hasBookAnchor, readBookInfo } from '../common/helpers/bookProgress';
import TagBottomSheet from './TagBottomSheet';
import PXCacheImageTouchable from './PXCacheImageTouchable';
import OverlayNovelPages from './OverlayNovelPages';
import OverlayMutedIndicator from './OverlayMutedIndicator';
import DetailFooter from './DetailFooter';
import { TopInsetList } from './FloatingTop';
import withWindowWidth from './withWindowWidth';
import * as searchHistoryActionCreators from '../common/actions/searchHistory';
import { makeGetTagsWithStatus } from '../common/selectors';
import { SCREENS, SEARCH_TYPES } from '../common/constants';
import { globalStyleVariables } from '../styles';

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
  },
  image: {
    resizeMode: 'contain',
  },
  mutedImageContainer: {
    flex: 1,
    // backgroundColor: globalStyleVariables.BACKGROUND_COLOR,
    height: 200,
  },
});

class NovelDetailContent extends Component {
  constructor(props) {
    super(props);
    const { itemIndex, currentIndex } = props;
    this.state = {
      isVisible: currentIndex === undefined || itemIndex === currentIndex, // currentIndex will be undefined if open from deep link
      isOpenTagBottomSheet: false,
      selectedTag: null,
      isMounted: false,
    };
  }

  componentDidMount() {
    this.setState({
      isMounted: true,
    });
  }

  componentDidUpdate() {
    const { itemIndex, currentIndex } = this.props;
    const { isVisible } = this.state;
    // stays visible afterwards, so that swiping back does not load again
    if (!isVisible && itemIndex === currentIndex) {
      // eslint-disable-next-line react/no-did-update-set-state
      this.setState({
        isVisible: true,
      });
    }
  }

  handleOnPressNovelImage = () => {
    const {
      item,
      navigation: { navigate },
    } = this.props;
    // Only an actual press on the displayed re-read CTA/cover resets the work.
    // Untrusted navigation params must never be able to delete a bookmark.
    if (this.canDisplayPlace() && this.props.bookInfo?.completed) this.props.resetBook(item.id);
    navigate(SCREENS.NovelReader, {
      novelId: item.id,
    });
  };

  canDisplayPlace() {
    const { item } = this.props;
    return item?.visible !== false && !item?.is_masked && !item?.is_mypixiv_only;
  }

  handleOnPressAvatar = (userId) => {
    const {
      navigation: { push },
    } = this.props;
    push(SCREENS.UserDetail, { userId });
  };

  handleOnPressTag = (tag) => {
    const {
      addSearchHistory,
      navigation: { push },
    } = this.props;
    addSearchHistory(tag);
    push(SCREENS.SearchResult, {
      word: tag,
      searchType: SEARCH_TYPES.NOVEL,
    });
  };

  handleOnLongPressTag = (tag) => {
    this.setState({
      isOpenTagBottomSheet: true,
      selectedTag: tag,
    });
  };

  handleOnCancelTagBottomSheet = () => {
    this.setState({
      isOpenTagBottomSheet: false,
    });
  };

  render() {
    const {
      item,
      navigation,
      route,
      authUser,
      highlightTags,
      muteTags,
      tags,
      isMuteUser,
      onLongPressImage,
      theme,
      windowWidth,
    } = this.props;
    const {
      isOpenTagBottomSheet,
      selectedTag,
      isVisible,
      isMounted,
    } = this.state;
    if (!isMounted) {
      return null;
    }
    const currentWidth = windowWidth || globalStyleVariables.getWindowWidth();
    const isMute = tags.some((t) => t.isMute) || isMuteUser;
    const { bookInfo, hasPlace, i18n = {} } = this.props;
    let readLabel = i18n.novelStartReading;
    if (this.canDisplayPlace() && bookInfo?.completed) readLabel = i18n.novelReadAgain;
    else if (this.canDisplayPlace() && (hasPlace || bookInfo)) readLabel = bookInfo?.tenths != null
      ? `${i18n.novelContinueReading} · ${displayPercent(bookInfo)}%`
      : i18n.novelContinueReading;
    return (
      <View style={[styles.container, { width: currentWidth }]}>
        <TopInsetList>
          <ScrollView>
            {isMute ? (
              <View
                style={[
                  styles.mutedImageContainer,
                  { backgroundColor: theme.colors.surface },
                ]}
              >
                <OverlayMutedIndicator />
              </View>
            ) : (
              <View>
                <PXCacheImageTouchable
                  key={item.image_urls.medium}
                  uri={item.image_urls.medium}
                  initWidth={currentWidth}
                  initHeight={200}
                  imageStyle={styles.image}
                  openWhenFailed
                  onPress={this.handleOnPressNovelImage}
                  onLongPress={onLongPressImage}
                />
                {item.page_count > 1 ? (
                  <OverlayNovelPages total={item.page_count} />
                ) : null}
              </View>
            )}
            {!isMute && item.visible !== false && !item.is_masked && (
              <Button testID="novel-reading-cta" mode="contained" onPress={this.handleOnPressNovelImage}>
                {readLabel}
              </Button>
            )}
            <DetailFooter
              item={item}
              tags={tags}
              navigation={navigation}
              route={route}
              authUser={authUser}
              onPressAvatar={this.handleOnPressAvatar}
              onPressTag={this.handleOnPressTag}
              onLongPressTag={this.handleOnLongPressTag}
              isDetailPageReady={isVisible}
            />
          </ScrollView>
        </TopInsetList>
        <TagBottomSheet
          visible={isOpenTagBottomSheet}
          selectedTag={selectedTag}
          isHighlight={highlightTags.includes(selectedTag)}
          isMute={muteTags.includes(selectedTag)}
          navigation={navigation}
          onCancel={this.handleOnCancelTagBottomSheet}
        />
      </View>
    );
  }
}

export default withWindowWidth(
  withTheme(
    connect(() => {
      const getTagsWithStatus = makeGetTagsWithStatus();
      return (state, props) => ({
        bookInfo: readBookInfo(state.readingProgressInfo?.byId?.[props.item.id]),
        hasPlace: hasBookAnchor(state.readingProgress?.[props.item.id]),
        highlightTags: state.highlightTags.items,
        muteTags: state.muteTags.items,
        isMuteUser: state.muteUsers.items.some(
          (m) => m.id === props.item.user.id,
        ),
        tags: getTagsWithStatus(state, props),
      });
    }, {
      ...searchHistoryActionCreators,
      resetBook: (novelId) => ({ type: READING_PROGRESS.CLEAR, payload: { novelId } }),
    })(NovelDetailContent),
  ),
);
