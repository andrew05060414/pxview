import React, { Component, forwardRef } from 'react';
import {
  StyleSheet,
  View,
  RefreshControl,
  Platform,
  DeviceEventEmitter,
  useWindowDimensions,
} from 'react-native';
import { useSelector } from 'react-redux';
import { useNavigation } from '@react-navigation/native';
import { useTheme, Button } from 'react-native-paper';
import IllustItem from './IllustItem';
import Loader from './Loader';
import LoadFailedView from './LoadFailedView';
import EmptyStateView from './EmptyStateView';
import PagedFlatList from './PagedFlatList';
import { TopInsetView } from './FloatingTop';
import { globalStyles, globalStyleVariables } from '../styles';
import { getResponsiveGridColumns } from '../common/helpers/gridColumns';
import { useFirstPageCount } from '../common/hooks';
import { SCREENS } from '../common/constants';
import { reportExpHomeEndProbe } from '../common/helpers/expHomeEndProbe';

const styles = StyleSheet.create({
  contentContainer: {
    flexGrow: 1,
  },
});

export class IllustList extends Component {
  componentDidMount() {
    this.scheduleExpHomeEnd();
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
    const previousProbe = prevProps.expHomeEndProbe;
    const probe = this.props.expHomeEndProbe;
    if (previousProbe?.token !== probe?.token) {
      this.invalidateExpHomeEnd(previousProbe?.token);
      this.expScroll = null;
      this.expScrollContentWidth = null;
      this.expTrustedContentSize = null;
      this.expContentSizePending = false;
      this.expScrollRequestedToken = null;
      this.expScheduledToken = null;
      this.expScheduledList = null;
      clearTimeout(this.expScrollTimer);
    }
    if (probe) {
      this.scheduleExpHomeEnd();
      if (
        items !== prevItems ||
        previousProbe?.token !== probe.token ||
        previousProbe?.safeBottom !== probe.safeBottom
      ) {
        this.measureExpHomeEnd();
      }
    }
    if (listKey && items && items.length && items !== prevItems) {
      DeviceEventEmitter.emit('masterListUpdate', {
        listKey,
        items: maxItems ? items.slice(0, maxItems) : items,
      });
    }
  }

  componentWillUnmount() {
    clearTimeout(this.expScrollTimer);
    this.invalidateExpHomeEnd(this.props.expHomeEndProbe?.token);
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
    const { hideBookmarkButton, windowWidth, expHomeEndProbe, data } = this.props;
    const cell = (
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
    if (
      expHomeEndProbe &&
      index === data.items.length - 1 &&
      Number(item.id) === 10030
    ) {
      // A physical native view for the real last fixture item, EXP only.
      return (
        <View
          collapsable={false}
          ref={this.setExpLastCell}
          onLayout={this.measureExpHomeEnd}
        >
          {cell}
        </View>
      );
    }
    return cell;
  };

  invalidateExpHomeEnd = (token) => {
    this.expMeasureSerial = (this.expMeasureSerial || 0) + 1;
    if (token) reportExpHomeEndProbe({ token });
  };

  setExpViewport = (ref) => {
    this.expViewport = ref;
    if (!ref) this.invalidateExpHomeEnd(this.props.expHomeEndProbe?.token);
  };

  setExpLastCell = (ref) => {
    this.expLastCell = ref;
    if (!ref) this.invalidateExpHomeEnd(this.props.expHomeEndProbe?.token);
  };

  // The retained home list may already be mounted and scrolled to its end.
  // Reset then scroll the actual fixture list for every fresh shell nonce.
  scheduleExpHomeEnd = () => {
    const { expHomeEndProbe, data } = this.props;
    const token = expHomeEndProbe?.token;
    const list = this.illustList;
    if (
      !token || !list ||
      (this.expScheduledToken === token && this.expScheduledList === list) ||
      !data.loaded || data.items?.length !== 30 ||
      Number(data.items[29]?.id) !== 10030 || data.nextUrl
    ) return;
    clearTimeout(this.expScrollTimer);
    this.expScheduledToken = token;
    this.expScheduledList = list;
    this.expScroll = null;
    this.expScrollContentWidth = null;
    this.expTrustedContentSize = null;
    this.expContentSizePending = false;
    this.expScrollRequestedToken = null;
    this.invalidateExpHomeEnd(token);
    list.scrollToOffset({ offset: 0, animated: false });
    this.expScrollTimer = setTimeout(() => {
      if (this.props.expHomeEndProbe?.token !== token ||
          this.expScheduledToken !== token || this.illustList !== list) return;
      this.expScrollRequestedToken = token;
      list.getScrollResponder()?.scrollToEnd({ animated: false });
    }, 2000);
  };

  handleExpHomeEndScroll = (e) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const token = this.props.expHomeEndProbe?.token;
    if (this.expScrollRequestedToken &&
        this.expScrollRequestedToken === token) {
      const contentHeight = contentSize?.height;
      const contentWidth = contentSize?.width;
      const trusted = this.expTrustedContentSize;
      if (trusted) {
        const heightMismatch =
          !Number.isFinite(contentHeight) ||
          Math.abs(contentHeight - trusted.height) > 1;
        const widthMismatch =
          !Number.isFinite(contentWidth) ||
          Math.abs(contentWidth - trusted.width) > 1;
        if (heightMismatch || widthMismatch) {
          this.props.onScroll?.(e);
          return;
        }
        this.expContentSizePending = false;
      }
      this.expScroll = {
        scrollY: contentOffset?.y,
        contentHeight,
        layoutHeight: layoutMeasurement?.height,
      };
      this.expScrollContentWidth =
        Number.isFinite(contentWidth) && contentWidth > 0 ? contentWidth : null;
      this.measureExpHomeEnd();
    }
    this.props.onScroll?.(e);
  };

  // The insets of the bars can arrive after the scroll. They move the last item
  // without a scroll event. Keep the latest trusted contentSize so every later
  // onScroll is validated against it, even after the first matching scroll.
  handleExpHomeEndContentSize = (width, height) => {
    const token = this.props.expHomeEndProbe?.token;
    if (!this.expScrollRequestedToken ||
        this.expScrollRequestedToken !== token) {
      return;
    }
    if (!Number.isFinite(width) || width <= 0 ||
        !Number.isFinite(height) || height <= 0) {
      this.expScroll = null;
      this.expScrollContentWidth = null;
      this.expTrustedContentSize = null;
      this.expContentSizePending = false;
      this.invalidateExpHomeEnd(token);
      return;
    }
    const matchesSize = (w, h) =>
      Number.isFinite(w) &&
      Number.isFinite(h) &&
      Math.abs(width - w) <= 1 &&
      Math.abs(height - h) <= 1;
    const trusted = this.expTrustedContentSize;
    if (trusted) {
      if (matchesSize(trusted.width, trusted.height)) {
        if (!this.expContentSizePending) {
          this.measureExpHomeEnd();
        }
        return;
      }
      this.expScroll = null;
      this.expScrollContentWidth = null;
      this.expTrustedContentSize = { width, height };
      this.expContentSizePending = true;
      this.invalidateExpHomeEnd(token);
      this.illustList?.getScrollResponder()?.scrollToEnd({ animated: false });
      return;
    }
    const prev = this.expScroll;
    if (prev && matchesSize(this.expScrollContentWidth, prev.contentHeight)) {
      this.expTrustedContentSize = { width, height };
      this.expContentSizePending = false;
      this.measureExpHomeEnd();
      return;
    }
    this.expScroll = null;
    this.expScrollContentWidth = null;
    this.expTrustedContentSize = { width, height };
    this.expContentSizePending = true;
    this.invalidateExpHomeEnd(token);
    this.illustList?.getScrollResponder()?.scrollToEnd({ animated: false });
  };

  measureExpHomeEnd = () => {
    const { expHomeEndProbe, data } = this.props;
    if (!expHomeEndProbe) return;
    const { token, glass, safeBottom } = expHomeEndProbe;
    const serial = (this.expMeasureSerial || 0) + 1;
    this.expMeasureSerial = serial;
    // Every new measurement invalidates an earlier success until both native
    // callbacks arrive. The CLI checks the nonce again after taking the picture.
    reportExpHomeEndProbe({ token });
    const viewport = this.expViewport;
    const terminal = this.expLastCell;
    const expectedLast = Number(data.items?.at(-1)?.id) === 10030;
    if (
      !viewport?.measureInWindow ||
      !terminal?.measureInWindow ||
      !this.expScroll ||
      this.expScrollRequestedToken !== token ||
      !expectedLast ||
      !data.loaded ||
      data.items?.length !== 30 ||
      data.nextUrl
    ) {
      return;
    }
    const scroll = this.expScroll;
    const current = () =>
      serial === this.expMeasureSerial &&
      token === this.props.expHomeEndProbe?.token;
    viewport.measureInWindow((x, y, width, height) => {
      if (!current()) return;
      terminal.measureInWindow((tx, ty, tw, th) => {
        if (!current()) return;
        reportExpHomeEndProbe({
          token,
          itemCount: 30,
          lastId: 10030,
          glass,
          safeBottom,
          ...scroll,
          viewport: { x, y, width, height },
          terminal: { x: tx, y: ty, width: tw, height: th },
        });
      });
    });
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
    if (this.props.expHomeEndProbe) {
      this.scheduleExpHomeEnd();
      this.measureExpHomeEnd();
    }
    if (onListLayout) {
      onListLayout(e, this.illustList);
    }
  };

  renderEmpty = () => {
    const {
      data: { nextUrl, loading, error },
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
    // Later pages may have items that no filter hides.
    return renderEmpty && !nextUrl ? renderEmpty() : null;
  };

  render() {
    const {
      data,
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
      expHomeEndProbe,
    } = this.props;
    const { items, loading, loaded, refreshing } = data;
    const isInitialLoading = !loaded && loading && !refreshing;
    return (
      <View
        ref={expHomeEndProbe ? this.setExpViewport : undefined}
        collapsable={expHomeEndProbe ? false : undefined}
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
            // remount when column count changes (fold/unfold) so cells
            // re-layout immediately instead of waiting for a manual refresh,
            // and for each first page, see useFirstPageCount
            key={`illust-grid-${this.getNumColumns()}-${firstPageCount}`}
            onLayout={this.handleOnLayout}
            innerRef={(ref) => {
              this.illustList = ref;
              if (innerRef) {
                innerRef.current = ref;
              }
            }}
            page={data}
            maxItems={maxItems}
            data={
              maxItems && items && items.length
                ? items.slice(0, maxItems)
                : items || []
            }
            numColumns={this.getNumColumns()}
            extraData={`${this.getNumColumns()}-${Math.round(this.props.windowWidth || 0)}${expHomeEndProbe ? `-${expHomeEndProbe.token}` : ''}`}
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
            loadMoreItems={loadMoreItems}
            contentContainerStyle={styles.contentContainer}
            ListEmptyComponent={this.renderEmpty}
            ListHeaderComponent={renderHeader}
            onScroll={expHomeEndProbe ? this.handleExpHomeEndScroll : onScroll}
            onContentSizeChange={
              expHomeEndProbe ? this.handleExpHomeEndContentSize : undefined
            }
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
