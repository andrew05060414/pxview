import React, { useEffect, useState, useRef, useMemo } from 'react';
import {
  View,
  StyleSheet,
  StatusBar,
  Platform,
  Dimensions,
  Linking,
  AppState,
  NativeModules,
} from 'react-native';
import {
  isExpBuild,
  parseTestTarget,
  setupExpMockEnvironment,
  navigateToTestScreen,
  reportShownScreen,
} from '../../common/helpers/expTestHarness';
import { useSelector } from 'react-redux';
import {
  NavigationContainer,
  DefaultTheme as NavigationDefaultTheme,
  DarkTheme as NavigationDarkTheme,
  CommonActions,
  StackActions,
} from '@react-navigation/native';
import { getActionFromState, getStateFromPath } from '@react-navigation/core';
import {
  disableFirebaseCollectionIfUnconfigured,
  logScreenView,
} from '../../common/helpers/firebase';
import { activityTracker } from '../../common/helpers/activityTracker';
import {
  MD2LightTheme as PaperDefaultTheme,
  MD2DarkTheme as PaperDarkTheme,
  Provider as PaperProvider,
} from 'react-native-paper';
import BootSplash from 'react-native-bootsplash';
import FlashMessage from 'react-native-flash-message';
import AppNavigator from '../../navigations/AppNavigator';
import AuthNavigator from '../../navigations/AuthNavigator';
import Loader from '../../components/Loader';
import ModalRoot from '../../containers/ModalRoot';
import PXSnackbar from '../../components/PXSnackbar';
import AppUpdateDialog from '../../components/AppUpdateDialog';
import ExpToastProbe from '../../components/ExpToastProbe';
import { THEME_TYPES, SCREENS } from '../../common/constants';
import { globalStyleVariables } from '../../styles';
import usePrevious from '../../common/hooks/usePrevious';
import HAS_LIQUID_GLASS from '../../common/helpers/liquidGlass';

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});

const paperSettings = { rippleEffectEnabled: false };

const buildTheme = (themeName) => {
  const extraColorsConfig = {
    primary: globalStyleVariables.PRIMARY_COLOR,
    accent: globalStyleVariables.PRIMARY_COLOR,
    activeTint:
      themeName === THEME_TYPES.DARK
        ? '#000000'
        : globalStyleVariables.PRIMARY_COLOR,
    modalTitleBackground:
      themeName === THEME_TYPES.DARK ? '#1a1a1a' : '#E9EBEE',
    bottomTabBarBackground:
      themeName === THEME_TYPES.DARK
        ? PaperDarkTheme.colors.surface
        : globalStyleVariables.PRIMARY_COLOR,
  };
  const paperTheme =
    themeName === THEME_TYPES.DARK ? PaperDarkTheme : PaperDefaultTheme;
  // Glass has no color of its own, it takes the one of the page.
  const headerColors = HAS_LIQUID_GLASS
    ? {
        headerBackground: paperTheme.colors.background,
        headerTint: paperTheme.colors.text,
      }
    : {
        headerBackground:
          themeName === THEME_TYPES.DARK
            ? '#1a1a1a'
            : globalStyleVariables.PRIMARY_COLOR,
        headerTint: globalStyleVariables.HEADER_TINT_COLOR,
      };
  const navTheme =
    themeName === THEME_TYPES.DARK
      ? NavigationDarkTheme
      : NavigationDefaultTheme;

  return {
    ...navTheme,
    ...paperTheme,
    fonts: {
      ...paperTheme.fonts,
      ...navTheme.fonts,
    },
    colors: {
      ...navTheme.colors,
      ...paperTheme.colors,
      ...extraColorsConfig,
      ...headerColors,
    },
  };
};

const getActiveRouteName = (state) => {
  if (!state || !state.routes || state.routes.length === 0) {
    return '';
  }
  const route = state.routes[state.index || 0];

  if (route && route.state) {
    // Dive into nested navigators
    return getActiveRouteName(route.state);
  }

  return route ? route.name : '';
};

const App = ({ testTarget }) => {
  const [, forceUpdate] = useState(0);
  const rehydrated = useSelector((state) => state.auth.rehydrated);
  const user = useSelector((state) => state.auth.user);
  const initialRouteName = useSelector(
    (state) => state.initialScreenSettings.routeName,
  );
  const themeName = useSelector((state) => state.theme.name);
  // App renders again on every resize and return to the app. A new theme object
  // each time would make every component that reads the theme do so too.
  const theme = useMemo(() => buildTheme(themeName), [themeName]);
  const navigationRef = useRef();
  const routeNameRef = useRef();
  const prevRehydrated = usePrevious(rehydrated);

  const linking = useMemo(
    () => ({
      prefixes: [
        'https://www.pixiv.net/en',
        'https://www.pixiv.net',
        'http://www.pixiv.net/en',
        'http://www.pixiv.net',
        'https://touch.pixiv.net',
        'pixiv://',
        ...(isExpBuild() ? ['pxview-exp://'] : []),
      ],
      config: {
        screens: {
          [SCREENS.Detail]: 'artworks/:illustId',
          [SCREENS.NovelDetail]: 'novel/show.php',
          [SCREENS.UserDetail]: 'users/:uid',
          // workaround to handle deep link to one screen with multiple path
          [`${SCREENS.Detail}-1`]: 'illusts/:illustId',
          [`${SCREENS.Detail}-2`]: 'member_illust.php',
          [`${SCREENS.NovelDetail}-1`]: 'novels/:novelId',
          [`${SCREENS.UserDetail}-1`]: 'member.php',
          [SCREENS.Login]: 'account/login',
        },
      },
      getStateFromPath: (path, options) => {
        const state = getStateFromPath(path, options);
        if (!state || !state.routes || state.routes.length === 0) {
          return state;
        }
        const newRoutes = [...state.routes];
        newRoutes[0].name = newRoutes[0].name.split('-')[0];
        let routes;
        if (user) {
          routes = [
            {
              name: SCREENS.Main, // Load tab navigation first
            },
            ...newRoutes,
          ];
        } else {
          routes = newRoutes;
        }
        return {
          ...state,
          routes,
        };
      },
      // Only called for links that arrive while the app is open. The state
      // above would replace every open screen, so only add the linked one.
      getActionFromState: (state, options) => {
        const rootState = navigationRef.current?.getRootState();
        if (!user || !rootState) {
          return getActionFromState(state, options);
        }
        const { name, params = {} } = state.routes[state.routes.length - 1];
        const currentRoute = rootState.routes[rootState.index];
        const isShowing =
          currentRoute.name === name &&
          Object.keys(params).every(
            (key) => currentRoute.params?.[key] === params[key],
          );
        return isShowing
          ? CommonActions.navigate(name, currentRoute.params)
          : StackActions.push(name, params);
      },
    }),
    [user],
  );

  useEffect(() => {
    disableFirebaseCollectionIfUnconfigured();
  }, []);

  useEffect(() => {
    BootSplash.hide({ fade: true }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!prevRehydrated && rehydrated) {
      BootSplash.hide({ fade: true }).catch(() => {});
    }
  }, [prevRehydrated, rehydrated]);

  const syncNavigationBar = () => {
    if (
      Platform.OS === 'android' &&
      NativeModules.SystemBars &&
      typeof NativeModules.SystemBars.setNavigationBarTheme === 'function'
    ) {
      NativeModules.SystemBars.setNavigationBarTheme(
        themeName === THEME_TYPES.DARK ||
          // black in both themes
          routeNameRef.current === SCREENS.ImagesViewer,
      );
    }
  };

  useEffect(() => {
    syncNavigationBar();

    const handleChange = () => {
      forceUpdate((n) => n + 1);
      syncNavigationBar();
    };
    const subscription = Dimensions.addEventListener('change', handleChange);

    const handleAppStateChange = (nextAppState) => {
      if (nextAppState === 'active') {
        forceUpdate((n) => n + 1);
        syncNavigationBar();
      }
    };
    const appStateSubscription = AppState.addEventListener(
      'change',
      handleAppStateChange,
    );

    return () => {
      if (subscription && typeof subscription.remove === 'function') {
        subscription.remove();
      } else {
        Dimensions.removeEventListener('change', handleChange);
      }
      if (
        appStateSubscription &&
        typeof appStateSubscription.remove === 'function'
      ) {
        appStateSubscription.remove();
      } else {
        AppState.removeEventListener('change', handleAppStateChange);
      }
    };
  }, [themeName]);

  useEffect(() => {
    if (!isExpBuild()) return;

    const handleUrl = (url) => {
      const target = parseTestTarget(null, url);
      if (target && navigationRef.current) {
        setupExpMockEnvironment(null, target);
        navigateToTestScreen(navigationRef.current, target);
      }
    };

    Linking.getInitialURL().then((url) => {
      if (url) handleUrl(url);
    });

    const sub = Linking.addEventListener('url', ({ url }) => {
      if (url) handleUrl(url);
    });

    return () => {
      if (sub && typeof sub.remove === 'function') {
        sub.remove();
      }
    };
  }, [testTarget]);
  const handleOnNavigationStateChange = (state) => {
    reportShownScreen(state);
    try {
      const previousRouteName = routeNameRef.current;
      const currentRouteName = getActiveRouteName(state);
      activityTracker.onNavigation(state);
      if (previousRouteName !== currentRouteName && currentRouteName) {
        logScreenView(currentRouteName, currentRouteName);
      }
      routeNameRef.current = currentRouteName;
      if (
        previousRouteName !== currentRouteName &&
        [previousRouteName, currentRouteName].includes(SCREENS.ImagesViewer)
      ) {
        syncNavigationBar();
      }
    } catch (e) {}
  };

  const handleOnReady = () => {
    if (navigationRef.current) {
      const state = navigationRef.current.getRootState();
      if (state) {
        routeNameRef.current = getActiveRouteName(state);
        activityTracker.onNavigation(state);
        reportShownScreen(state);
      }
      if (isExpBuild() && testTarget) {
        setupExpMockEnvironment(null, testTarget);
        navigateToTestScreen(navigationRef.current, testTarget);
      }
    }
  };

  let renderComponent;
  if (!rehydrated && !(isExpBuild() && testTarget)) {
    renderComponent = <Loader />;
  } else if (user || (isExpBuild() && testTarget)) {
    renderComponent = <AppNavigator initialRouteName={initialRouteName} />;
  } else {
    renderComponent = <AuthNavigator />;
  }

  return (
    <PaperProvider theme={theme} settings={paperSettings}>
      {!rehydrated && !(isExpBuild() && testTarget) ? (
        <Loader />
      ) : (
        <NavigationContainer
          ref={navigationRef}
          linking={linking}
          fallback={<Loader />}
          onReady={handleOnReady}
          theme={theme}
          onStateChange={handleOnNavigationStateChange}
        >
          <View style={styles.container}>
            <StatusBar
              barStyle={
                Platform.OS === 'ios' && themeName === THEME_TYPES.LIGHT
                  ? 'dark-content'
                  : 'light-content'
              }
              backgroundColor={
                themeName === THEME_TYPES.DARK
                  ? PaperDarkTheme.colors.surface
                  : 'rgb(33,123,178)'
              }
              animated
            />
            {renderComponent}
            <FlashMessage />
            <ModalRoot />
            <AppUpdateDialog />
            {isExpBuild() ? <ExpToastProbe /> : null}
          </View>
        </NavigationContainer>
      )}
      {/* also while loading, where an expired session is noticed */}
      <PXSnackbar />
    </PaperProvider>
  );
};

export default App;

