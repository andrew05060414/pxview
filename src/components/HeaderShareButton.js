import React from 'react';
import { StyleSheet } from 'react-native';
import Icon from 'react-native-vector-icons/Entypo';
import PXTouchable from './PXTouchable';
import useHeaderTint from '../common/hooks/useHeaderTint';

const styles = StyleSheet.create({
  icon: {
    padding: 10,
  },
});

const HeaderShareButton = ({ onPress, ...restProps }) => {
  const tint = useHeaderTint();
  return (
    <PXTouchable onPress={onPress} {...restProps}>
      <Icon name="share" size={20} style={styles.icon} color={tint} />
    </PXTouchable>
  );
};

export default HeaderShareButton;
