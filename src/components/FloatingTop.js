import React, {
  cloneElement,
  createContext,
  useContext,
  useState,
} from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from 'react-native-paper';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import HAS_LIQUID_GLASS from '../common/helpers/liquidGlass';

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  bar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1,
  },
});

// What a bar is about as high as, until it is measured.
const BAR_HEIGHT = 52;

// Height of the glass bars that float over the top of the content. It is 0
// where the bars are not glass and take their own space.
const TopInsetContext = createContext(0);
export const TopInsetProvider = TopInsetContext.Provider;
export const useTopInset = () => useContext(TopInsetContext);

// Wrap around a vertical list: it scrolls behind the bars, but starts below
// them. A list inside of it has nothing to keep clear of any more.
export const TopInsetList = ({ children }) => {
  const topInset = useTopInset();
  const { contentContainerStyle, refreshControl } = children.props;
  return (
    <TopInsetProvider value={0}>
      {topInset
        ? cloneElement(children, {
            contentContainerStyle: [
              contentContainerStyle,
              { paddingTop: topInset },
            ],
            scrollIndicatorInsets: { top: topInset },
            refreshControl:
              refreshControl &&
              cloneElement(refreshControl, { progressViewOffset: topInset }),
          })
        : children}
    </TopInsetProvider>
  );
};

// For content that does not scroll behind the bars.
export const TopInsetView = ({ style, ...restProps }) => {
  const topInset = useTopInset();
  return (
    <TopInsetProvider value={0}>
      <View
        style={topInset ? [style, { paddingTop: topInset }] : style}
        // eslint-disable-next-line react/jsx-props-no-spreading
        {...restProps}
      />
    </TopInsetProvider>
  );
};

// Keeps the status bar and a title readable while content scrolls behind them.
export const TopFade = ({ color }) => {
  const theme = useTheme();
  const base = color || theme.colors.background;
  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        {
          experimental_backgroundImage: `linear-gradient(to bottom, ${base}f2 0%, ${base}cc 75%, ${base}00 100%)`,
        },
      ]}
    />
  );
};

export const FloatingBar = ({ style, onChangeHeight, children }) => (
  <View
    pointerEvents="box-none"
    style={[styles.bar, style]}
    onLayout={(e) => onChangeHeight(e.nativeEvent.layout.height)}
  >
    <TopFade />
    {children}
  </View>
);

export const useFloatingBarHeight = (top) => useState(top + BAR_HEIGHT);

// A page with a bar of its own at the top.
const FloatingTop = ({ bar, children }) => {
  const insets = useContext(SafeAreaInsetsContext);
  const [height, setHeight] = useFloatingBarHeight(insets?.top || 0);
  if (!HAS_LIQUID_GLASS) {
    return (
      <>
        {bar}
        {children}
      </>
    );
  }
  return (
    <View style={styles.container}>
      <FloatingBar onChangeHeight={setHeight}>{bar}</FloatingBar>
      <TopInsetProvider value={height}>{children}</TopInsetProvider>
    </View>
  );
};

export default FloatingTop;
