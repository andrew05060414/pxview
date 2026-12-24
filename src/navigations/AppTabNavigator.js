import React from 'react';
import { Platform } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import FontAwesome from 'react-native-vector-icons/FontAwesome';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import { useTheme } from 'react-native-paper';
import { useLocalization } from '../components/Localization';
import tabs from './tabs';

const Tab = createBottomTabNavigator();

const AppTabNavigator = ({ initialRouteName }) => {
  const { i18n } = useLocalization();
  const theme = useTheme();

  return (
    <Tab.Navigator
      initialRouteName={initialRouteName}
      screenOptions={{
        headerShown: false,
        // on Android it would move up and stay on top of the keyboard
        tabBarHideOnKeyboard: Platform.OS === 'android',
        tabBarActiveTintColor: '#ffffff',
        tabBarInactiveTintColor: 'rgba(255, 255, 255, 0.7)',
        tabBarStyle: {
          backgroundColor: theme.colors.bottomTabBarBackground,
          borderTopWidth: 0,
        },
      }}
    >
      {tabs.map(({ name, getComponent, label, icon, iconType }) => {
        const IconComponent =
          iconType === 'material' ? MaterialIcons : FontAwesome;
        return (
          <Tab.Screen
            key={name}
            name={name}
            getComponent={getComponent}
            options={{
              tabBarLabel: i18n[label],
              tabBarIcon: ({ color }) => (
                <IconComponent name={icon} size={22} color={color} />
              ),
            }}
          />
        );
      })}
    </Tab.Navigator>
  );
};

export default AppTabNavigator;
