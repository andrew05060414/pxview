import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import GlassView from './GlassView';

export const GLASS_FAB_SIZE = 52;

const styles = StyleSheet.create({
  circle: {
    width: GLASS_FAB_SIZE,
    height: GLASS_FAB_SIZE,
    borderRadius: GLASS_FAB_SIZE / 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

// Dark glass, so that the grey and the red heart stay readable over a white
// page as well as over a picture.
const GlassFab = ({ style, children, ...restProps }) => (
  <GlassView
    dark
    interactive
    tintColor="rgba(30, 30, 30, 0.55)"
    style={[styles.circle, style]}
  >
    {/* eslint-disable-next-line react/jsx-props-no-spreading */}
    <Pressable accessibilityRole="button" style={styles.circle} {...restProps}>
      {/* an icon with its own touchable would swallow the tap */}
      <View pointerEvents="none">{children}</View>
    </Pressable>
  </GlassView>
);

export default GlassFab;
