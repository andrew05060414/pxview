import React, { Component, forwardRef } from 'react';
import {
  StyleSheet,
  View,
  RefreshControl,
  Platform,
  DeviceEventEmitter,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useTheme, Divider } from 'react-native-paper';
import NovelItem from './NovelItem';
import Loader from './Loader';
import LoadFailedView from './LoadFailedView';
import PagedFlatList from './PagedFlatList';
import { TopInsetView } from './FloatingTop';
import { globalStyles } from '../styles';
import { SCREENS } from '../common/constants';
import { useFirstPageCount } from '../common/hooks';

const styles = StyleSheet.create({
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
      data: { nextUrl, loading, error },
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
    // Later pages may have items that no filter hides.
    return renderEmpty && !nextUrl ? renderEmpty() : null;
  };

  renderSeparator = () => <Divider />;

  render() {
    const {
      data,
      onRefresh,
      renderHeader,
      loadMoreItems,
      onScroll,
      onEndReachedThreshold,
      showsVerticalScrollIndicator,
      maxItems,
      maxAutoPages,
      theme,
      innerRef,
      firstPageCount,
    } = this.props;
    const { items, loading, loaded, refreshing } = data;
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
        {isInitialLoading && renderHeader && (
          <TopInsetView>{renderHeader()}</TopInsetView>
        )}
        {isInitialLoading && <Loader />}
        {!isInitialLoading ? (
          <PagedFlatList
            key={firstPageCount}
            onLayout={this.handleOnLayout}
            innerRef={(ref) => {
              this.novelList = ref;
              if (innerRef) {
                innerRef.current = ref;
              }
            }}
            page={data}
            maxItems={maxItems}
            maxAutoPages={maxAutoPages}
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
            loadMoreItems={loadMoreItems}
            contentContainerStyle={styles.contentContainer}
            ListEmptyComponent={this.renderEmpty}
            ListHeaderComponent={renderHeader}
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
