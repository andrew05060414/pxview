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

const HeaderSubmitButton = ({ onPress, disabled }) => {
  const tint = useHeaderTint();
  return (
    <PXTouchable onPress={onPress} disabled={disabled}>
      <Icon
        name="pencil"
        style={styles.icon}
        size={20}
        color={disabled ? 'gray' : tint}
      />
    </PXTouchable>
  );
};

export default HeaderSubmitButton;
