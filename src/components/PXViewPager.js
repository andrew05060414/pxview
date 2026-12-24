import React, { Component, createRef } from 'react';
import { View, Platform, FlatList } from 'react-native';
import { withTheme } from 'react-native-paper';
import ViewPager from 'react-native-pager-view';
import Loader from './Loader';
import withWindowWidth from './withWindowWidth';
import { globalStyles, globalStyleVariables } from '../styles';

const LIST_WINDOW_SIZE = 3;

class PXViewPager extends Component {
  state = {
    isMounted: false,
    items: this.props.items,
    pagerKey: 0,
  };

  listRef = createRef();

  static getDerivedStateFromProps({ items, keyExtractor }, state) {
    if (items === state.items) {
      return null;
    }
    // Both pagers keep the current page when pages are added at the end. Any
    // other change can move or remove that page, so start over at `index`.
    const isOnlyAppended = state.items.every(
      (item, i) =>
        i < items.length && keyExtractor(items[i], i) === keyExtractor(item, i),
    );
    return {
      items,
      pagerKey: isOnlyAppended ? state.pagerKey : state.pagerKey + 1,
    };
  }

  componentDidMount() {
    this.setState({
      isMounted: true,
    });
  }

  componentDidUpdate({ windowWidth: prevWindowWidth }) {
    const { index, windowWidth } = this.props;
    if (Platform.OS !== 'android' && windowWidth !== prevWindowWidth) {
      // The pages have another width now, but the list keeps its offset.
      this.listRef.current?.scrollToIndex({ index, animated: false });
    }
  }

  handleOnIOSViewPagerPageSelected = (e) => {
    const { onPageSelected } = this.props;
    const { contentOffset } = e.nativeEvent;
    const viewSize = e.nativeEvent.layoutMeasurement;
    // Divide the horizontal offset by the width of the view to see which page is visible
    const index = Math.round(contentOffset.x / viewSize.width);
    if (index > -1) {
      onPageSelected(index);
    }
  };

  handleOnAndroidViewPagerPageSelected = (e) => {
    const { items, onEndReached } = this.props;
    // const { position } = e.nativeEvent;
    const { onPageSelected } = this.props;
    const index = e.nativeEvent.position;
    onPageSelected(index);
    if (onEndReached && index >= items.length - 2) {
      onEndReached();
    }
  };

  renderContentForAndroid = () => {
    const { items, keyExtractor, renderContent, index, theme } = this.props;
    const size = Math.floor(LIST_WINDOW_SIZE / 2);
    return items.map((item, i) => {
      if (i >= index - size && i <= index + size) {
        return renderContent({ item, index: i });
      }
      const key = keyExtractor(item, i);
      // The pager holds every item of the list, often hundreds, so only the
      // pages that a quick swipe can reach get an animated Loader.
      const isNextToContent = i >= index - size - 1 && i <= index + size + 1;
      return (
        <View key={key} style={{ backgroundColor: theme.colors.background }}>
          {isNextToContent && <Loader />}
        </View>
      );
    });
  };

  render() {
    const {
      items,
      index,
      keyExtractor,
      renderContent,
      onEndReached,
      theme,
      windowWidth,
    } = this.props;
    const { isMounted, pagerKey } = this.state;
    const currentWidth = windowWidth || globalStyleVariables.getWindowWidth();
    if (Platform.OS === 'android') {
      if (!isMounted) {
        return <Loader />;
      }
      return (
        <ViewPager
          key={`pxViewPager-${pagerKey}`}
          initialPage={index}
          style={[
            globalStyles.container,
            { width: '100%', backgroundColor: theme.colors.background },
          ]}
          onPageSelected={this.handleOnAndroidViewPagerPageSelected}
        >
          {this.renderContentForAndroid()}
        </ViewPager>
      );
    }
    return (
      <FlatList
        ref={this.listRef}
        key={`pxViewPager-${pagerKey}`}
        data={items}
        keyExtractor={keyExtractor}
        renderItem={renderContent}
        extraData={currentWidth}
        scrollEventThrottle={16}
        onMomentumScrollEnd={this.handleOnIOSViewPagerPageSelected}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.1}
        horizontal
        initialScrollIndex={index}
        windowSize={LIST_WINDOW_SIZE}
        initialNumToRender={3}
        pagingEnabled
        debug={false}
        maxToRenderPerBatch={LIST_WINDOW_SIZE}
        getItemLayout={(data, i) => ({
          length: currentWidth,
          offset: currentWidth * i,
          index: i,
        })}
      />
    );
  }
}

export default withWindowWidth(withTheme(PXViewPager));
