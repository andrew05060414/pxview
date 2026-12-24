import React from 'react';
import { StyleSheet } from 'react-native';
import { Dialog } from 'react-native-paper';
import GlassView from './GlassView';
import HAS_LIQUID_GLASS from '../common/helpers/liquidGlass';

const styles = StyleSheet.create({
  dialog: {
    backgroundColor: 'transparent',
    elevation: 0,
    shadowOpacity: 0,
  },
  // Dialog gives its first child a top margin, which would cut the glass short.
  glass: {
    marginTop: 0,
    paddingTop: 24,
    borderRadius: 32,
    overflow: 'hidden',
  },
});

// A Dialog of react-native-paper, drawn in glass where the system has it.
const GlassDialog = ({ children, style, ...restProps }) =>
  HAS_LIQUID_GLASS ? (
    // eslint-disable-next-line react/jsx-props-no-spreading
    <Dialog {...restProps} style={[styles.dialog, style]}>
      <GlassView style={styles.glass}>{children}</GlassView>
    </Dialog>
  ) : (
    // eslint-disable-next-line react/jsx-props-no-spreading
    <Dialog {...restProps} style={style}>
      {children}
    </Dialog>
  );

export default GlassDialog;
