import React, { useContext } from 'react';
import { StyleSheet, Platform, View, useWindowDimensions } from 'react-native';
import { TabView, TabBar } from 'react-native-tab-view';
import { useTheme } from 'react-native-paper';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import GlassView from './GlassView';
import {
  FloatingBar,
  TopInsetProvider,
  useFloatingBarHeight,
  useTopInset,
} from './FloatingTop';
import HAS_LIQUID_GLASS from '../common/helpers/liquidGlass';

// Up to this many tabs the glass bar does not need the whole width.
const COMPACT_TAB_COUNT = 3;
const COMPACT_TAB_WIDTH = 92;

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  label: {
    marginVertical: 8,
    marginHorizontal: 0,
  },
  glass: {
    marginHorizontal: 12,
    marginBottom: 8,
    borderRadius: 24,
    overflow: 'hidden',
  },
  tabBarOnGlass: {
    backgroundColor: 'transparent',
    shadowOpacity: 0,
  },
  indicatorOnGlass: {
    height: '100%',
    borderRadius: 24,
    backgroundColor: 'rgba(127, 127, 127, .2)',
  },
  compact: {
    alignSelf: 'center',
    borderRadius: 20,
  },
  compactTab: {
    width: COMPACT_TAB_WIDTH,
    minHeight: 38,
    padding: 4,
  },
  compactLabel: {
    marginVertical: 0,
    marginHorizontal: 0,
  },
  // The indicator of tabs with different widths is stretched, which would
  // distort round corners.
  lineOnGlass: {
    bottom: 6,
    marginHorizontal: 16,
  },
});

// react-native-tab-view 4 reads label styling from the options of TabView,
// the labelStyle prop of TabBar no longer exists.
const COMMON_OPTIONS = { labelStyle: styles.label };
const COMPACT_OPTIONS = { labelStyle: styles.compactLabel };

const PXTabView = ({
  navigationState,
  renderScene,
  onIndexChange,
  lazy = true,
  includeStatusBarPadding,
  scrollEnabled,
  renderTabBar,
  lazyPreloadDistance,
  style,
  ...restProps
}) => {
  const theme = useTheme();
  const insets = useContext(SafeAreaInsetsContext);
  const { width: windowWidth } = useWindowDimensions();
  const initialLayout = { width: windowWidth };

  const paddingTop = (includeStatusBarPadding && insets?.top) || 0;
  const topInset = useTopInset();
  const [barHeight, setBarHeight] = useFloatingBarHeight(topInset + paddingTop);

  const isCompact =
    !scrollEnabled && navigationState.routes.length <= COMPACT_TAB_COUNT;

  const renderGlassTabBar = (props) => (
    <GlassView
      style={[
        styles.glass,
        isCompact && [
          styles.compact,
          { width: navigationState.routes.length * COMPACT_TAB_WIDTH },
        ],
      ]}
    >
      <TabBar
        style={styles.tabBarOnGlass}
        tabStyle={
          isCompact
            ? styles.compactTab
            : { width: scrollEnabled ? 'auto' : undefined }
        }
        indicatorStyle={
          scrollEnabled
            ? [styles.lineOnGlass, { backgroundColor: theme.colors.primary }]
            : styles.indicatorOnGlass
        }
        activeColor={theme.colors.primary}
        inactiveColor={theme.colors.text}
        scrollEnabled={scrollEnabled}
        // eslint-disable-next-line react/jsx-props-no-spreading
        {...props}
      />
    </GlassView>
  );

  const handleRenderTabBar = (props) => {
    if (HAS_LIQUID_GLASS) {
      const tabBar = (renderTabBar || renderGlassTabBar)(props);
      return (
        tabBar && (
          <FloatingBar
            style={{ paddingTop: topInset + paddingTop }}
            onChangeHeight={setBarHeight}
          >
            {tabBar}
          </FloatingBar>
        )
      );
    }
    if (renderTabBar) {
      return <View style={{ paddingTop }}>{renderTabBar(props)}</View>;
    }
    return (
      <TabBar
        style={{
          paddingTop,
          backgroundColor: theme.colors.headerBackground,
        }}
        tabStyle={[
          {
            width: scrollEnabled ? 'auto' : undefined,
          },
        ]}
        scrollEnabled={scrollEnabled}
        // eslint-disable-next-line react/jsx-props-no-spreading
        {...props}
      />
    );
  };

  // const renderPager = (props) =>
  //   Platform.OS === 'ios' ? (
  //     <TabViewPagerScroll {...props} />
  //   ) : (
  //     <TabViewPagerPan {...props} />
  //   );

  return (
    <TopInsetProvider value={HAS_LIQUID_GLASS ? barHeight : 0}>
      <TabView
        style={[
          styles.container,
          { width: '100%', backgroundColor: theme.colors.background },
          style,
        ]}
        navigationState={navigationState}
        renderScene={renderScene}
        onIndexChange={onIndexChange}
        initialLayout={initialLayout}
        renderTabBar={handleRenderTabBar}
        commonOptions={
          HAS_LIQUID_GLASS && isCompact ? COMPACT_OPTIONS : COMMON_OPTIONS
        }
        removeClippedSubviews={Platform.OS === 'android'}
        // renderPager={(props) => (
        //   // eslint-disable-next-line react/jsx-props-no-spreading
        //   <ViewPagerAdapter {...props} transition="scroll" />
        // )}
        lazy={lazy}
        lazyPreloadDistance={lazyPreloadDistance}
        // eslint-disable-next-line react/jsx-props-no-spreading
        {...restProps}
      />
    </TopInsetProvider>
  );
};

export default PXTabView;
