import React, { Component } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import BottomInset from './BottomInset';
import { TopInsetList } from './FloatingTop';
import Loader from './Loader';
import ViewMoreButton from './ViewMoreButton';

// Pixiv answers too many requests in a short time with an error.
const MAX_AUTO_PAGES = 5;

const styles = StyleSheet.create({
  footer: {
    marginBottom: 20,
  },
  failedFooterLoader: {
    opacity: 0,
  },
});

/**
 * A FlatList that loads its next pages, also while its rows do not fill the
 * screen because a filter hides most of them.
 *
 * FlatList reports its end once per content height. A page that adds no height
 * would therefore be the last one, as such a list cannot be scrolled either.
 * Pages that nobody scrolled for are limited, then a button asks for more.
 *
 * `page` is the state of the list: nextUrl, loading and error. A new first page
 * needs a new key, see useFirstPageCount. `maxAutoPages` is for lists whose
 * pages take more than one request.
 */
class PagedFlatList extends Component {
  state = { pausedUrl: null };

  visibleHeight = 0;

  contentHeight = undefined;

  laidOutRows = 0;

  scrollOffset = 0;

  // Since the last answer. Only a scroll or the button may repeat a failed page.
  hasScrolled = false;

  // Until this list is rendered with the new state of its page.
  isRequested = false;

  // Pages that were requested in a row without a scroll.
  autoPageCount = 0;

  componentDidUpdate(prevProps) {
    const { data, page } = this.props;
    const { data: prevData, page: prevPage } = prevProps;
    if (
      page.nextUrl !== prevPage.nextUrl ||
      page.loading !== prevPage.loading ||
      page.error !== prevPage.error
    ) {
      this.isRequested = false;
      this.hasScrolled = false;
    }
    if (data.length !== prevData.length) {
      this.laidOutRows = Math.min(this.laidOutRows, this.getRowCount());
      if (page.nextUrl === prevPage.nextUrl) {
        // No page has arrived, so a filter was changed.
        this.autoPageCount = 0;
      }
    }
    if (this.isShort()) {
      this.loadNextPage(false);
    }
  }

  getRowCount = () => {
    const { data, numColumns } = this.props;
    return Math.ceil(data.length / (numColumns || 1));
  };

  // Rows are rendered in batches, so the height is only final when the last one
  // is laid out.
  isShort = () =>
    this.visibleHeight > 0 &&
    this.contentHeight < this.visibleHeight + 1 &&
    this.laidOutRows >= this.getRowCount();

  loadNextPage = (canRetry) => {
    const {
      page: { nextUrl, loading, error },
      loadMoreItems,
      maxItems,
      maxAutoPages = MAX_AUTO_PAGES,
    } = this.props;
    const { pausedUrl } = this.state;
    if (!nextUrl || loading || this.isRequested || !loadMoreItems || maxItems) {
      return;
    }
    if (this.autoPageCount >= maxAutoPages || (error && !canRetry)) {
      if (pausedUrl !== nextUrl) {
        this.setState({ pausedUrl: nextUrl });
      }
      return;
    }
    this.autoPageCount += 1;
    this.isRequested = true;
    loadMoreItems();
  };

  // The layout events of one commit come in no particular order, but React
  // updates only after all of them.
  handleOnMeasure = () => {
    if (this.isShort()) {
      this.forceUpdate();
    }
  };

  handleOnLayout = (e) => {
    const { onLayout } = this.props;
    this.visibleHeight = e.nativeEvent.layout.height;
    this.handleOnMeasure();
    if (onLayout) {
      onLayout(e);
    }
  };

  handleOnContentSizeChange = (width, height) => {
    const { onContentSizeChange } = this.props;
    this.contentHeight = height;
    this.handleOnMeasure();
    if (onContentSizeChange) {
      onContentSizeChange(width, height);
    }
  };

  handleOnRowLayout = (index) => {
    this.laidOutRows = Math.max(this.laidOutRows, index + 1);
    this.handleOnMeasure();
  };

  handleOnScroll = (e) => {
    const { onScroll } = this.props;
    // Only the user moves a list down. It moves up by itself when it gets
    // shorter, and iOS moves it above its top for the refresh indicator.
    const offset = Math.max(e.nativeEvent.contentOffset.y, 0);
    if (offset > this.scrollOffset) {
      this.hasScrolled = true;
      this.autoPageCount = 0;
    }
    this.scrollOffset = offset;
    if (onScroll) {
      onScroll(e);
    }
  };

  // Also called when the height of the content changes, for example because a
  // page has failed.
  handleOnEndReached = () => this.loadNextPage(this.hasScrolled);

  handleOnPressViewMore = () => {
    this.autoPageCount = 0;
    this.loadNextPage(true);
  };

  renderCell = ({ index, style, onFocusCapture, onLayout, children }) => (
    <View
      style={style}
      onFocusCapture={onFocusCapture}
      onLayout={(e) => {
        if (onLayout) {
          onLayout(e);
        }
        this.handleOnRowLayout(index);
      }}
    >
      {children}
    </View>
  );

  renderFooterContent = () => {
    const {
      data,
      page: { nextUrl, loading, error },
    } = this.props;
    const { pausedUrl } = this.state;
    if (!nextUrl) {
      return null;
    }
    // Scrolling repeats a failed page only in a list that is long enough to
    // leave its end. An empty list that has failed already shows
    // LoadFailedView.
    if (!loading && (error ? data.length : pausedUrl === nextUrl)) {
      return <ViewMoreButton onPress={this.handleOnPressViewMore} />;
    }
    // Keeps the height of an empty list: FlatList calls onEndReached again
    // whenever the content height changes.
    return loading || error ? (
      <Loader style={loading ? null : styles.failedFooterLoader} />
    ) : null;
  };

  renderFooter = () => {
    const { maxItems } = this.props;
    const content = this.renderFooterContent();
    return (
      <>
        {content && <View style={styles.footer}>{content}</View>}
        {/* a preview with maxItems is followed by other content */}
        {!maxItems && <BottomInset />}
      </>
    );
  };

  render() {
    const { extraData, innerRef } = this.props;
    const { pausedUrl } = this.state;
    return (
      <TopInsetList>
        <FlatList
          // eslint-disable-next-line react/jsx-props-no-spreading
          {...this.props}
          ref={innerRef}
          extraData={`${extraData}-${pausedUrl}`}
          CellRendererComponent={this.renderCell}
          ListFooterComponent={this.renderFooter}
          onLayout={this.handleOnLayout}
          onContentSizeChange={this.handleOnContentSizeChange}
          onScroll={this.handleOnScroll}
          onEndReached={this.handleOnEndReached}
        />
      </TopInsetList>
    );
  }
}

export default PagedFlatList;
