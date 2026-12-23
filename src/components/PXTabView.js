import React, { useContext } from 'react';
import { StyleSheet, Platform, View, useWindowDimensions } from 'react-native';
import { TabView, TabBar } from 'react-native-tab-view';
import { useTheme } from 'react-native-paper';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  label: {
    marginVertical: 8,
    marginHorizontal: 0,
  },
});

// react-native-tab-view 4 reads label styling from the options of TabView,
// the labelStyle prop of TabBar no longer exists.
const COMMON_OPTIONS = { labelStyle: styles.label };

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

  const handleRenderTabBar = (props) => {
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
      commonOptions={COMMON_OPTIONS}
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
  );
};

export default PXTabView;
