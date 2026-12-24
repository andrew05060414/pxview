import React from 'react';
import { createNativeBottomTabNavigator } from '@react-navigation/bottom-tabs/unstable';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useTheme } from 'react-native-paper';
import { useLocalization } from '../components/Localization';
import tabs from './tabs';

const Tab = createNativeBottomTabNavigator();

// The tab bar floats over the screens. Inside of a tab iOS counts it as unsafe
// area, which is where BottomInset gets its height from.
const renderTabLayout = ({ children }) => (
  <SafeAreaProvider>{children}</SafeAreaProvider>
);

// The tab bar of the system, drawn in glass on iOS 26 and later.
const AppGlassTabNavigator = ({ initialRouteName }) => {
  const { i18n } = useLocalization();
  const theme = useTheme();

  return (
    <Tab.Navigator
      initialRouteName={initialRouteName}
      screenLayout={renderTabLayout}
      screenOptions={{
        lazy: true,
        tabBarActiveTintColor: theme.colors.primary,
        // The screens leave room for the status bar and the tab bar themselves.
        overrideScrollViewContentInsetAdjustmentBehavior: false,
      }}
    >
      {tabs.map(({ name, getComponent, label, sfSymbol }) => (
        <Tab.Screen
          key={name}
          name={name}
          getComponent={getComponent}
          options={{
            tabBarLabel: i18n[label],
            tabBarIcon: { type: 'sfSymbol', name: sfSymbol },
          }}
        />
      ))}
    </Tab.Navigator>
  );
};

export default AppGlassTabNavigator;
