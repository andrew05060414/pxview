import React from 'react';
import { StyleSheet } from 'react-native';
import GlassView from './GlassView';
import HAS_LIQUID_GLASS from '../common/helpers/liquidGlass';

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    height: 44,
    borderRadius: 22,
    paddingLeft: 7,
    paddingRight: 16,
  },
});

// Pictures scroll behind the name of the author, which needs a calm background.
const HeaderTitleGlass = ({ children }) =>
  HAS_LIQUID_GLASS ? (
    <GlassView style={styles.container}>{children}</GlassView>
  ) : (
    children
  );

export default HeaderTitleGlass;
