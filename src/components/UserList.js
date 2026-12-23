import React, { Component, forwardRef } from 'react';
import {
  StyleSheet,
  View,
  FlatList,
  RefreshControl,
  useWindowDimensions,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Text, useTheme } from 'react-native-paper';
import BottomInset from './BottomInset';
import Loader from './Loader';
import LoadFailedView from './LoadFailedView';
import PXTouchable from './PXTouchable';
import PXThumbnailTouchable from './PXThumbnailTouchable';
import FollowButtonContainer from '../containers/FollowButtonContainer';
import IllustItem from './IllustItem';
import NovelItem from './NovelItem';
import { SCREENS } from '../common/constants';
import { useFirstPageCount } from '../common/hooks';

const AVATAR_SIZE = 50;
const PREVIEW_COLUMNS = 3;

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  itemContainer: {
    marginBottom: 20,
  },
  imagePreviews: {
    flex: 1,
    flexDirection: 'row',
  },
  userInfoContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginLeft: 80,
    marginRight: 5,
    marginVertical: 5,
  },
  userInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarContainer: {
    position: 'absolute',
    left: 10,
    right: 0,
    bottom: 10,
    flex: 1,
    width: AVATAR_SIZE,
  },
  footer: {
    marginBottom: 20,
  },
  failedFooterLoader: {
    opacity: 0,
  },
});

class UserList extends Component {
  renderItem = ({ item }) => {
    const { theme, windowWidth } = this.props;
    return (
      <View
        key={item.user.id}
        style={[
          styles.itemContainer,
          { backgroundColor: theme.colors.surface },
        ]}
      >
        <View style={styles.imagePreviews}>
          {item.illusts &&
            item.illusts.map((illust, index) => (
              <IllustItem
                key={`userIllust-${illust.id}`}
                illustId={illust.id}
                index={index}
                numColumns={PREVIEW_COLUMNS}
                windowWidth={windowWidth}
                onPressItem={() =>
                  this.handleOnPressIllustPreview(item.illusts, index)
                }
              />
            ))}
          {(!item.illusts || !item.illusts.length) &&
            item.novels &&
            item.novels.map((novel, index) => (
              <NovelItem
                key={`userNovel-${novel.id}`}
                gridView
                novelId={novel.id}
                index={index}
                numColumns={PREVIEW_COLUMNS}
                windowWidth={windowWidth}
                onPressItem={() =>
                  this.handleOnPressNovelPreview(item.novels, index)
                }
              />
            ))}
        </View>
        <View style={styles.userInfoContainer}>
          <PXTouchable
            style={styles.userInfo}
            onPress={() => this.handleOnPressAvatar(item.user.id)}
          >
            <Text>{item.user.name}</Text>
          </PXTouchable>
          <FollowButtonContainer userId={item.user.id} />
        </View>
        <View style={styles.avatarContainer}>
          <PXThumbnailTouchable
            uri={item.user.profile_image_urls.medium}
            size={AVATAR_SIZE}
            onPress={() => this.handleOnPressAvatar(item.user.id)}
          />
        </View>
      </View>
    );
  };

  renderFooter = () => {
    const {
      userList: { nextUrl, loading, error },
    } = this.props;
    // A failed page keeps the footer's height, see IllustList.
    return (
      <>
        {nextUrl && (loading || error) ? (
          <View style={styles.footer}>
            <Loader style={loading ? null : styles.failedFooterLoader} />
          </View>
        ) : null}
        <BottomInset />
      </>
    );
  };

  renderEmpty = () => {
    const {
      userList: { loading, error },
      onRefresh,
    } = this.props;
    return error && !loading ? <LoadFailedView onRetry={onRefresh} /> : null;
  };

  handleOnPressIllustPreview = (illusts, index) => {
    const {
      navigation: { push },
    } = this.props;
    push(SCREENS.Detail, { items: illusts, index });
  };

  handleOnPressNovelPreview = (novels, index) => {
    const {
      navigation: { push },
    } = this.props;
    push(SCREENS.NovelDetail, { items: novels, index });
  };

  handleOnPressAvatar = (userId) => {
    const {
      navigation: { push },
    } = this.props;
    push(SCREENS.UserDetail, { userId });
  };

  render() {
    const {
      userList: { items, loading, loaded, refreshing },
      loadMoreItems,
      onRefresh,
      theme,
      innerRef,
      windowWidth,
      firstPageCount,
    } = this.props;
    const isInitialLoading = !loaded && loading && !refreshing;
    return (
      <View
        style={[styles.container, { backgroundColor: theme.colors.background }]}
      >
        {isInitialLoading && <Loader />}
        {!isInitialLoading ? (
          <FlatList
            key={firstPageCount}
            ref={innerRef}
            data={items || []}
            extraData={windowWidth}
            keyExtractor={(item) => item.user.id.toString()}
            renderItem={this.renderItem}
            onEndReachedThreshold={0.1}
            onEndReached={loadMoreItems}
            ListEmptyComponent={this.renderEmpty}
            ListFooterComponent={this.renderFooter}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
            }
          />
        ) : null}
      </View>
    );
  }
}

export default forwardRef((props, ref) => {
  const navigation = useNavigation();
  const theme = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const firstPageCount = useFirstPageCount(props.userList.loaded);
  return (
    // eslint-disable-next-line react/jsx-props-no-spreading
    <UserList
      {...props}
      navigation={navigation}
      theme={theme}
      windowWidth={windowWidth}
      firstPageCount={firstPageCount}
      innerRef={ref}
    />
  );
});
