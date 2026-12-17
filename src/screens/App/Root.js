/* eslint react/prefer-stateless-function:0 */
import 'react-native-gesture-handler'; // https://github.com/kmagiera/react-native-gesture-handler/issues/320
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import React, { Component } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import * as Keychain from 'react-native-keychain';
import { reporter } from '../../common/helpers/pxviewEvents';
import { AppRegistry, AppState } from 'react-native';
import { enableScreens } from 'react-native-screens';
import { Provider } from 'react-redux';
import { PersistGate } from 'redux-persist/integration/react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import App from './App';
import { LocalizationProvider } from '../../components/Localization';
import Loader from '../../components/Loader';
import i18n from '../../common/helpers/i18n';
import configureStore from '../../common/store/configureStore';
import {
  isExpBuild,
  parseTestTarget,
  setupExpMockEnvironment,
} from '../../common/helpers/expTestHarness';

const service = { service: 'pxview.events.token' };
reporter.start(
  AsyncStorage,
  {
    async read(endpoint) {
      const saved = await Keychain.getGenericPassword(service);
      if (!saved || saved.username !== endpoint)
        throw new Error('Missing PXRead token');
      return saved.password;
    },
    async write(endpoint, token) {
      if (!(await Keychain.setGenericPassword(endpoint, token, service)))
        throw new Error('Cannot store PXRead token');
    },
    clear: () => Keychain.resetGenericPassword(service),
  },
  NetInfo,
  AppState,
);

const { store, persistor } = configureStore();

enableScreens();

if (process.env.NODE_ENV === 'production') {
  // eslint-disable-line no-undef
  [
    'assert',
    'clear',
    'count',
    'debug',
    'dir',
    'dirxml',
    'error',
    'exception',
    'group',
    'groupCollapsed',
    'groupEnd',
    'info',
    'log',
    'profile',
    'profileEnd',
    'table',
    'time',
    'timeEnd',
    'timeStamp',
    'trace',
    'warn',
  ].forEach((methodName) => {
    // eslint-disable-next-line no-console
    console[methodName] = () => {};
  });
}

class Root extends Component {
  constructor(props) {
    super(props);
    if (isExpBuild()) {
      const testTarget = parseTestTarget(props);
      if (testTarget) {
        setupExpMockEnvironment(store, testTarget);
      }
    }
  }

  render() {
    const testTarget = isExpBuild() ? parseTestTarget(this.props) : null;
    return (
      <Provider store={store}>
        <LocalizationProvider i18n={i18n}>
          <GestureHandlerRootView style={{ flex: 1 }}>
            <SafeAreaProvider>
              <PersistGate loading={<Loader />} persistor={persistor}>
                <App testTarget={testTarget} />
              </PersistGate>
            </SafeAreaProvider>
          </GestureHandlerRootView>
        </LocalizationProvider>
      </Provider>
    );
  }
}

AppRegistry.registerComponent('PxViewR', () => Root);
