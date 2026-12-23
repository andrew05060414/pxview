import React, { Component, forwardRef } from 'react';
import {
  StyleSheet,
  View,
  RefreshControl,
  FlatList,
  Platform,
  DeviceEventEmitter,
  useWindowDimensions,
} from 'react-native';
import { useSelector } from 'react-redux';
import { useNavigation } from '@react-navigation/native';
import { useTheme, Button } from 'react-native-paper';
import BottomInset from './BottomInset';
import IllustItem from './IllustItem';
import Loader from './Loader';
import LoadFailedView from './LoadFailedView';
import EmptyStateView from './EmptyStateView';
import { globalStyles, globalStyleVariables } from '../styles';
import { getResponsiveGridColumns } from '../common/helpers/gridColumns';
import { useFirstPageCount } from '../common/hooks';
import { SCREENS } from '../common/constants';

const styles = StyleSheet.create({
  footer: {
    marginBottom: 20,
  },
  failedFooterLoader: {
    opacity: 0,
  },
  contentContainer: {
    flexGrow: 1,
  },
});

export class IllustList extends Component {
  componentDidMount() {
    const { listKey, loadMoreItems } = this.props;
    if (listKey && loadMoreItems) {
      this.onDetailListEndReachedListener = DeviceEventEmitter.addListener(
        `onDetailListEndReached`,
        this.handleOnDetailListEndReached,
      );
    }
  }

  componentDidUpdate(prevProps) {
    const {
      data: { items: prevItems },
    } = prevProps;
    const {
      data: { items },
      listKey,
      maxItems,
    } = this.props;
    if (listKey && items && items.length && items !== prevItems) {
      DeviceEventEmitter.emit('masterListUpdate', {
        listKey,
        items: maxItems ? items.slice(0, maxItems) : items,
      });
    }
  }

  componentWillUnmount() {
    if (this.onDetailListEndReachedListener) {
      this.onDetailListEndReachedListener.remove();
    }
  }

  handleOnDetailListEndReached = ({ parentListKey }) => {
    const { loadMoreItems, listKey } = this.props;
    if (loadMoreItems && listKey === parentListKey) {
      loadMoreItems();
    }
  };

  getNumColumns = () => {
    const { windowWidth } = this.props;
    return getResponsiveGridColumns(
      windowWidth ?? globalStyleVariables.getWindowWidth(),
    );
  };

  getItemWidth = () => {
    const { windowWidth } = this.props;
    return (
      (windowWidth ?? globalStyleVariables.getWindowWidth()) /
      this.getNumColumns()
    );
  };

  renderItem = ({ item, index }) => {
    const { hideBookmarkButton, windowWidth } = this.props;
    return (
      <IllustItem
        key={item.id}
        illustId={item.id}
        index={index}
        numColumns={this.getNumColumns()}
        windowWidth={windowWidth}
        hideBookmarkButton={hideBookmarkButton}
        onPressItem={() => this.handleOnPressItem(item, index)}
      />
    );
  };

  renderFooter = () => {
    const {
      data: { nextUrl, loading, error },
    } = this.props;
    // A failed page keeps the footer's height: FlatList calls onEndReached
    // again whenever the content height changes, so dropping the footer here
    // would request the failed page in an endless loop.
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

  handleOnPressItem = (item, index) => {
    const {
      data: { items },
      navigation: { push },
      listKey,
      maxItems,
    } = this.props;
    push(SCREENS.Detail, {
      items: maxItems ? items.slice(0, maxItems) : items,
      index,
      parentListKey: listKey,
    });
  };

  handleOnLayout = (e) => {
    const { onListLayout } = this.props;
    if (onListLayout) {
      onListLayout(e, this.illustList);
    }
  };

  renderEmpty = () => {
    const {
      data: { loading, error },
      renderEmpty,
      onRefresh,
    } = this.props;
    // if (!isConnected) {
    //   // todo
    //   return (
    //     <EmptyStateView
    //       iconName="users"
    //       iconType="font-awesome"
    //       title="title here"
    //       description="some description"
    //       actionButton={
    //         <Button mode="contained" onPress={onRefresh}>
    //           Reload
    //         </Button>
    //       }
    //     />
    //   );
    // }
    // A refresh empties the list before the new items arrive.
    if (loading) {
      return null;
    }
    if (error && onRefresh) {
      return <LoadFailedView onRetry={onRefresh} />;
    }
    return renderEmpty ? renderEmpty() : null;
  };

  render() {
    const {
      data: { items, loading, loaded, refreshing },
      listKey,
      onRefresh,
      renderHeader,
      loadMoreItems,
      onScroll,
      onEndReachedThreshold,
      showsVerticalScrollIndicator,
      maxItems,
      theme,
      innerRef,
      firstPageCount,
    } = this.props;
    const isInitialLoading = !loaded && loading && !refreshing;
    return (
      <View
        style={[
          globalStyles.container,
          { backgroundColor: theme.colors.background },
        ]}
      >
        {isInitialLoading && renderHeader && renderHeader()}
        {isInitialLoading && <Loader />}
        {!isInitialLoading ? (
          <FlatList
            // remount when column count changes (fold/unfold) so cells
            // re-layout immediately instead of waiting for a manual refresh,
            // and for each first page, see useFirstPageCount
            key={`illust-grid-${this.getNumColumns()}-${firstPageCount}`}
            onLayout={this.handleOnLayout}
            ref={(ref) => {
              this.illustList = ref;
              if (innerRef) {
                innerRef.current = ref;
              }
            }}
            data={
              maxItems && items && items.length
                ? items.slice(0, maxItems)
                : items || []
            }
            numColumns={this.getNumColumns()}
            extraData={`${this.getNumColumns()}-${Math.round(this.props.windowWidth || 0)}`}
            keyExtractor={(item) => item.id.toString()}
            listKey={listKey}
            renderItem={this.renderItem}
            getItemLayout={(data, index) => ({
              length: this.getItemWidth(),
              offset: this.getItemWidth() * index,
              index,
            })}
            removeClippedSubviews={Platform.OS === 'android'}
            initialNumToRender={5}
            onEndReachedThreshold={onEndReachedThreshold || 0.1}
            onEndReached={loadMoreItems}
            contentContainerStyle={styles.contentContainer}
            ListEmptyComponent={this.renderEmpty}
            ListHeaderComponent={renderHeader}
            ListFooterComponent={this.renderFooter}
            onScroll={onScroll}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
            }
            showsVerticalScrollIndicator={
              showsVerticalScrollIndicator !== null
                ? showsVerticalScrollIndicator
                : true
            }
          />
        ) : null}
      </View>
    );
  }
}

export default forwardRef((props, ref) => {
  const theme = useTheme();
  const navigation = useNavigation();
  const { width: windowWidth } = useWindowDimensions();
  const firstPageCount = useFirstPageCount(props.data.loaded);
  // const isConnected = useSelector((state) => state.network.isConnected);
  return (
    <IllustList
      // eslint-disable-next-line react/jsx-props-no-spreading
      {...props}
      // isConnected={isConnected}
      theme={theme}
      navigation={navigation}
      windowWidth={windowWidth}
      firstPageCount={firstPageCount}
      innerRef={ref}
    />
  );
});
