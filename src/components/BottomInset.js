import React, { useContext } from 'react';
import { View } from 'react-native';
import { BottomTabBarHeightContext } from '@react-navigation/bottom-tabs';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

// Height of the navigation bar, home indicator or glass tab bar that is drawn
// over the end of the screen. A tab bar that is not glass takes its own space
// and already keeps clear of the others.
export const useBottomInset = () => {
  const insets = useContext(SafeAreaInsetsContext);
  const tabBarHeight = useContext(BottomTabBarHeightContext);
  return insets && tabBarHeight === undefined ? insets.bottom : 0;
};

// Put at the end of scrolling content, so that it still scrolls behind the
// transparent navigation bar but its last row can be moved clear of it.
const BottomInset = () => <View style={{ height: useBottomInset() }} />;

export default BottomInset;
