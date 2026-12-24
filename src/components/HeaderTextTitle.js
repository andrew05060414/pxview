import React from 'react';
import { View, Text, StyleSheet, Platform } from 'react-native';
import useHeaderTint from '../common/hooks/useHeaderTint';

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: Platform.OS === 'android' ? 'flex-start' : 'center',
  },
  text: {
    fontSize: 17,
    fontWeight: '600',
    textAlign: 'center',
    marginHorizontal: 16,
  },
});

const HeaderTextTitle = ({ children }) => {
  const tint = useHeaderTint();
  return (
    <View style={styles.container}>
      <Text style={[styles.text, { color: tint }]}>{children}</Text>
    </View>
  );
};

export default HeaderTextTitle;
