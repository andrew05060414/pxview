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

const HeaderInfoButton = ({ onPress, color, style, ...restProps }) => {
  const tint = useHeaderTint();
  return (
    <PXTouchable onPress={onPress} style={style} {...restProps}>
      <Icon
        name="info-circle"
        size={20}
        style={styles.icon}
        color={color || tint}
      />
    </PXTouchable>
  );
};

export default HeaderInfoButton;
