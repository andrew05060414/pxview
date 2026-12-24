import React from 'react';
import { StyleSheet } from 'react-native';
import Icon from 'react-native-vector-icons/FontAwesome';
import PXTouchable from './PXTouchable';
import useHeaderTint from '../common/hooks/useHeaderTint';

const styles = StyleSheet.create({
  icon: {
    padding: 10,
  },
});

const HeaderEncyclopediaButton = ({ onPress, color, ...restProps }) => {
  const tint = useHeaderTint();
  return (
    <PXTouchable onPress={onPress} {...restProps}>
      <Icon name="book" size={20} style={styles.icon} color={color || tint} />
    </PXTouchable>
  );
};

export default HeaderEncyclopediaButton;
