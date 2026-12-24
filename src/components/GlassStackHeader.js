import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { getHeaderTitle } from '@react-navigation/elements';
import PXHeader from './PXHeader';
import useHeaderTint from '../common/hooks/useHeaderTint';

const styles = StyleSheet.create({
  title: {
    flex: 1,
    fontSize: 17,
    fontWeight: '600',
    textAlign: 'center',
  },
  // as wide as the back button, keeps the title in the middle
  spacer: {
    width: 44,
  },
});

const Title = ({ children }) => {
  const tint = useHeaderTint();
  return (
    <Text
      accessibilityRole="header"
      numberOfLines={1}
      style={[styles.title, { color: tint }]}
    >
      {children}
    </Text>
  );
};

// Takes the place of the header of the system in a native stack.
const GlassStackHeader = ({ back, options, route }) => {
  const headerRight = options.headerRight?.({ canGoBack: Boolean(back) });
  return (
    <PXHeader
      showBackButton={Boolean(back)}
      headerTitle={
        <>
          <Title>{getHeaderTitle(options, route.name)}</Title>
          {back && !headerRight && <View style={styles.spacer} />}
        </>
      }
      headerRight={headerRight}
    />
  );
};

export default GlassStackHeader;
