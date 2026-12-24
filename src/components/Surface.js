import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from 'react-native-paper';
import GlassView from './GlassView';
import HAS_LIQUID_GLASS from '../common/helpers/liquidGlass';

const styles = StyleSheet.create({
  solid: {
    elevation: 1,
  },
});

// The material of a Card, for shapes that bring their own size and corners.
const Surface = ({ style, children }) => {
  const theme = useTheme();
  if (HAS_LIQUID_GLASS) {
    return <GlassView style={style}>{children}</GlassView>;
  }
  return (
    <View
      style={[
        styles.solid,
        { backgroundColor: theme.dark ? '#1f1f1f' : '#ffffff' },
        style,
      ]}
    >
      {children}
    </View>
  );
};

export default Surface;
