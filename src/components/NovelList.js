import React, { Component, forwardRef } from 'react';
import {
  StyleSheet,
  View,
  RefreshControl,
  FlatList,
  Platform,
  DeviceEventEmitter,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useTheme, Divider } from 'react-native-paper';
import BottomInset from './BottomInset';
import NovelItem from './NovelItem';
import Loader from './Loader';
import LoadFailedView from './LoadFailedView';
import { globalStyles } from '../styles';
import { SCREENS } from '../common/constants';
import { useFirstPageCount } from '../common/hooks';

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

export class NovelList extends Component {
  componentDidMount() {
    const { listKey, loadMoreItems } = this.props;
    if (listKey && loadMoreItems) {
      this.onNovelDetailListEndReachedListener = DeviceEventEmitter.addListener(
        `onNovelDetailListEndReached`,
        this.handleOnNovelDetailListEndReached,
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
    if (this.onNovelDetailListEndReachedListener) {
      this.onNovelDetailListEndReachedListener.remove();
    }
  }

  handleOnNovelDetailListEndReached = ({ parentListKey }) => {
    const { loadMoreItems, listKey } = this.props;
    if (loadMoreItems && listKey === parentListKey) {
      loadMoreItems();
    }
  };

  renderItem = ({ item, index }) => (
    <NovelItem
      key={item.id}
      novelId={item.id}
      index={index}
      onPressItem={() => this.handleOnPressItem(item, index)}
    />
  );

  renderFooter = () => {
    const {
      data: { nextUrl, loading, error },
      maxItems,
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
        {/* a preview with maxItems is followed by other content */}
        {!maxItems && <BottomInset />}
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
    push(SCREENS.NovelDetail, {
      items: maxItems ? items.slice(0, maxItems) : items,
      index,
      parentListKey: listKey,
    });
  };

  handleOnLayout = (e) => {
    const { onListLayout } = this.props;
    if (onListLayout) {
      onListLayout(e, this.novelList);
    }
  };

  renderEmpty = () => {
    const {
      data: { loading, error },
      renderEmpty,
      onRefresh,
    } = this.props;
    // A refresh empties the list before the new items arrive.
    if (loading) {
      return null;
    }
    if (error && onRefresh) {
      return <LoadFailedView onRetry={onRefresh} />;
    }
    return renderEmpty ? renderEmpty() : null;
  };

  renderSeparator = () => <Divider />;

  render() {
    const {
      data: { items, loading, loaded, refreshing },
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
    // A preview (maxItems) sits inside another list and has no refresh control
    // of its own that could show a running refresh.
    const isInitialLoading = !loaded && loading && (!refreshing || !!maxItems);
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
            key={firstPageCount}
            onLayout={this.handleOnLayout}
            ref={(ref) => {
              this.novelList = ref;
              if (innerRef) {
                innerRef.current = ref;
              }
            }}
            data={
              maxItems && items && items.length
                ? items.slice(0, maxItems)
                : items || []
            }
            keyExtractor={(item) => item.id.toString()}
            renderItem={this.renderItem}
            removeClippedSubviews={Platform.OS === 'android'}
            initialNumToRender={5}
            onEndReachedThreshold={onEndReachedThreshold || 0.1}
            onEndReached={loadMoreItems}
            contentContainerStyle={styles.contentContainer}
            ListEmptyComponent={this.renderEmpty}
            ListHeaderComponent={renderHeader}
            ListFooterComponent={this.renderFooter}
            ItemSeparatorComponent={this.renderSeparator}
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
  const firstPageCount = useFirstPageCount(props.data.loaded);
  return (
    <NovelList
      // eslint-disable-next-line react/jsx-props-no-spreading
      {...props}
      theme={theme}
      navigation={navigation}
      firstPageCount={firstPageCount}
      innerRef={ref}
    />
  );
});
