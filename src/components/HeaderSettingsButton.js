import React from 'react';
import { StyleSheet } from 'react-native';
import Icon from 'react-native-vector-icons/FontAwesome';
import PXTouchable from './PXTouchable';
import useHeaderTint from '../common/hooks/useHeaderTint';
import HAS_LIQUID_GLASS from '../common/helpers/liquidGlass';

const styles = StyleSheet.create({
  icon: {
    paddingVertical: 10,
    paddingLeft: 10,
    paddingRight: 20,
  },
  iconOnGlass: {
    width: 44,
    paddingVertical: 12,
    textAlign: 'center',
  },
});

const HeaderSettingsButton = ({ onPress, color, style, ...restProps }) => {
  const tint = useHeaderTint();
  return (
    <PXTouchable onPress={onPress} style={style} {...restProps}>
      <Icon
        name="cog"
        size={20}
        style={HAS_LIQUID_GLASS ? styles.iconOnGlass : styles.icon}
        color={color || tint}
      />
    </PXTouchable>
  );
};

export default HeaderSettingsButton;
