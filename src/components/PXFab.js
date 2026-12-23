import React from 'react';
import { StyleSheet } from 'react-native';
import { FAB } from 'react-native-paper';
import { useBottomInset } from './BottomInset';

const styles = StyleSheet.create({
  fab: {
    position: 'absolute',
    right: 30,
    backgroundColor: '#fff',
  },
});

const PXFab = (props) => {
  const bottomInset = useBottomInset();
  return (
    // eslint-disable-next-line react/jsx-props-no-spreading
    <FAB style={[styles.fab, { bottom: 30 + bottomInset }]} {...props} />
  );
};

export default PXFab;
