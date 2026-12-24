import React from 'react';
import { StyleSheet } from 'react-native';
import { FAB, Icon } from 'react-native-paper';
import { useBottomInset } from './BottomInset';
import GlassFab from './GlassFab';
import HAS_LIQUID_GLASS from '../common/helpers/liquidGlass';

const styles = StyleSheet.create({
  fab: {
    position: 'absolute',
    right: 30,
    backgroundColor: '#fff',
  },
  glassFab: {
    position: 'absolute',
    right: 30,
  },
});

const PXFab = (props) => {
  const bottomInset = useBottomInset();
  const position = { bottom: 30 + bottomInset };
  if (HAS_LIQUID_GLASS) {
    const { icon, onPress, onLongPress, label, accessibilityLabel } = props;
    return (
      <GlassFab
        style={[styles.glassFab, position]}
        onPress={onPress}
        onLongPress={onLongPress}
        accessibilityLabel={accessibilityLabel || label}
      >
        <Icon source={icon} size={24} color="#fff" />
      </GlassFab>
    );
  }
  return (
    // eslint-disable-next-line react/jsx-props-no-spreading
    <FAB style={[styles.fab, position]} {...props} />
  );
};

export default PXFab;
