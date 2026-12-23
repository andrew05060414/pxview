import React from 'react';
import { Platform } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import FontAwesome from 'react-native-vector-icons/FontAwesome';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import { useTheme } from 'react-native-paper';
import { SCREENS } from '../common/constants';
import { useLocalization } from '../components/Localization';

const Tab = createBottomTabNavigator();

// A tab is evaluated when it is opened for the first time. The start tab is a
// setting of the user, so it cannot be a fixed import.
const screens = {
  Recommended: () => require('../screens/Recommended/Recommended').default,
  RankingPreview: () => require('../screens/Ranking/RankingPreview').default,
  Trending: () => require('../screens/Trending/Trending').default,
  NewWorks: () => require('../screens/NewWorks/NewWorks').default,
  MyPage: () => require('../screens/MyPage/MyPage').default,
};

const TabBarIcon = ({ color, name, iconType }) => {
  const IconComponent = iconType === 'material' ? MaterialIcons : FontAwesome;
  return <IconComponent name={name} size={22} color={color} />;
};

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
      <Tab.Screen
        name={SCREENS.Recommended}
        getComponent={screens.Recommended}
        options={{
          tabBarLabel: i18n.recommended,
          tabBarIcon: ({ color, focused }) => (
            <TabBarIcon name="thumbs-up" color={color} focused={focused} />
          ),
        }}
      />
      <Tab.Screen
        name={SCREENS.RankingPreview}
        getComponent={screens.RankingPreview}
        options={{
          tabBarLabel: i18n.ranking,
          tabBarIcon: ({ color, focused }) => (
            <TabBarIcon name="trophy" color={color} focused={focused} />
          ),
        }}
      />
      <Tab.Screen
        name={SCREENS.Trending}
        getComponent={screens.Trending}
        options={{
          tabBarLabel: i18n.search,
          tabBarIcon: ({ color, focused }) => (
            <TabBarIcon name="search" color={color} focused={focused} />
          ),
        }}
      />
      <Tab.Screen
        name={SCREENS.NewWorks}
        getComponent={screens.NewWorks}
        options={{
          tabBarLabel: i18n.newest,
          tabBarIcon: ({ color, focused }) => (
            <TabBarIcon
              name="fiber-new"
              iconType="material"
              color={color}
              focused={focused}
            />
          ),
        }}
      />
      <Tab.Screen
        name={SCREENS.MyPageTab}
        getComponent={screens.MyPage}
        options={{
          tabBarLabel: i18n.myPage,
          tabBarIcon: ({ color, focused }) => (
            <TabBarIcon name="user" color={color} focused={focused} />
          ),
        }}
      />
    </Tab.Navigator>
  );
};

export default AppTabNavigator;
