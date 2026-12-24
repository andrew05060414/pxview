import React from 'react';
import { StyleSheet } from 'react-native';
import Icon from 'react-native-vector-icons/FontAwesome';
import PXTouchable from './PXTouchable';
import useHeaderTint from '../common/hooks/useHeaderTint';

const styles = StyleSheet.create({
  icon: {
    paddingVertical: 10,
    paddingLeft: 10,
    paddingRight: 20,
  },
});

const HeaderMenuButton = ({ onPress, color, style, ...restProps }) => {
  const tint = useHeaderTint();
  return (
    <PXTouchable onPress={onPress} style={style} {...restProps}>
      <Icon
        name="ellipsis-v"
        size={20}
        style={styles.icon}
        color={color || tint}
      />
    </PXTouchable>
  );
};

export default HeaderMenuButton;
