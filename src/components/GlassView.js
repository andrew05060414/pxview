import React from 'react';
import { View } from 'react-native';
import { useTheme } from 'react-native-paper';
import HAS_LIQUID_GLASS from '../common/helpers/liquidGlass';

// Its module exists on iOS only.
const LiquidGlassView = HAS_LIQUID_GLASS
  ? require('@callstack/liquid-glass').LiquidGlassView
  : View;

// The theme is chosen in the app and can differ from the one of the phone.
const GlassView = ({ dark, ...restProps }) => {
  const theme = useTheme();
  return (
    <LiquidGlassView
      colorScheme={dark ?? theme.dark ? 'dark' : 'light'}
      // eslint-disable-next-line react/jsx-props-no-spreading
      {...restProps}
    />
  );
};

export default GlassView;
