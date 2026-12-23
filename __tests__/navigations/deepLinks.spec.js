import React from 'react';
import { Linking } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { Provider } from 'react-redux';
import { combineReducers, createStore } from 'redux';
import App from '../../src/screens/App/App';
import authReducer from '../../src/common/reducers/auth';
import { rehydrateSuccess } from '../../src/common/actions/auth';
import { SCREENS, THEME_TYPES } from '../../src/common/constants';

// A stack without native views: it renders every screen it holds.
jest.mock('@react-navigation/native-stack', () => {
  const ReactLib = require('react');
  const {
    createNavigatorFactory,
    StackRouter,
    useNavigationBuilder,
  } = require('@react-navigation/native');
  const Navigator = (props) => {
    const { state, descriptors, NavigationContent } = useNavigationBuilder(
      StackRouter,
      props,
    );
    return ReactLib.createElement(
      NavigationContent,
      null,
      state.routes.map(({ key }) =>
        ReactLib.createElement(
          ReactLib.Fragment,
          { key },
          descriptors[key].render(),
        ),
      ),
    );
  };
  return { createNativeStackNavigator: createNavigatorFactory(Navigator) };
});

let mockRootNavigation;

jest.mock('../../src/navigations/AppNavigator', () => {
  const ReactLib = require('react');
  const {
    createNativeStackNavigator,
  } = require('@react-navigation/native-stack');
  const { SCREENS: names } = require('../../src/common/constants');
  const Stack = createNativeStackNavigator();
  const Main = ({ navigation }) => {
    mockRootNavigation = navigation;
    return null;
  };
  const Empty = () => null;
  return () =>
    ReactLib.createElement(
      Stack.Navigator,
      { initialRouteName: names.Main },
      ReactLib.createElement(Stack.Screen, { name: names.Main, component: Main }),
      [
        names.Detail,
        names.NovelDetail,
        names.UserDetail,
        names.NovelReader,
        names.Settings,
      ].map((name) =>
        ReactLib.createElement(Stack.Screen, {
          key: name,
          name,
          component: Empty,
        }),
      ),
    );
});

jest.mock('../../src/screens/Auth/Auth', () => {
  const ReactLib = require('react');
  return (props) => {
    mockRootNavigation = props.navigation;
    return ReactLib.createElement('Auth');
  };
});
jest.mock('../../src/screens/Auth/SignUp', () => 'SignUp');
jest.mock('../../src/screens/MyPage/PrivacyPolicy', () => 'PrivacyPolicy');
jest.mock('../../src/components/PXWebView', () => 'PXWebView');
jest.mock('../../src/components/Loader', () => 'Loader');
jest.mock('../../src/components/PXSnackbar', () => 'PXSnackbar');
jest.mock('../../src/containers/ModalRoot', () => 'ModalRoot');
jest.mock('../../src/components/Localization', () => ({
  useLocalization: () => ({ i18n: {} }),
}));
jest.mock('react-native-flash-message', () => 'FlashMessage');
jest.mock('react-native-bootsplash', () => ({
  hide: () => Promise.resolve(),
}));
jest.mock('../../src/common/helpers/firebase', () => ({
  disableFirebaseCollectionIfUnconfigured: () => {},
  logScreenView: () => {},
}));
jest.mock('../../src/common/helpers/pkce', () => ({}));

describe('links opened with the app', () => {
  let app;
  let listeners;

  // `initialUrl` is the link that started the app.
  const start = async ({ user = null, initialUrl } = {}) => {
    mockRootNavigation = undefined;
    listeners = new Set();
    Linking.addEventListener.mockImplementation((_type, listener) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    });
    Linking.getInitialURL.mockResolvedValue(initialUrl);
    const store = createStore(
      combineReducers({
        auth: authReducer,
        theme: (state = { name: THEME_TYPES.LIGHT }) => state,
        initialScreenSettings: (state = {}) => state,
      }),
      { auth: { user, loading: false } },
    );
    store.dispatch(rehydrateSuccess());
    await act(async () => {
      app = renderer.create(
        <Provider store={store}>
          <App />
        </Provider>,
      );
    });
  };

  const openLink = (url) =>
    act(async () => {
      [...listeners].forEach((listener) => listener({ url }));
    });

  const openScreen = (name, params) =>
    act(async () => {
      mockRootNavigation.push(name, params);
    });

  const getScreens = () =>
    mockRootNavigation
      .getState()
      .routes.map(({ name, params }) => (params ? [name, params] : [name]));

  afterEach(async () => {
    await act(async () => {
      app.unmount();
    });
  });

  describe('while logged in', () => {
    const user = { id: 1 };

    it('opens a link on top of the home screen at start', async () => {
      await start({ user, initialUrl: 'https://www.pixiv.net/artworks/123' });

      expect(getScreens()).toEqual([
        [SCREENS.Main],
        [SCREENS.Detail, { illustId: '123' }],
      ]);
    });

    it('keeps the open screens when a link arrives', async () => {
      await start({ user });
      await openScreen(SCREENS.NovelReader, { novelId: 5 });
      const openRoutes = mockRootNavigation.getState().routes;

      await openLink('https://www.pixiv.net/artworks/123');

      expect(getScreens()).toEqual([
        [SCREENS.Main],
        [SCREENS.NovelReader, { novelId: 5 }],
        [SCREENS.Detail, { illustId: '123' }],
      ]);
      expect(mockRootNavigation.getState().routes.slice(0, 2)).toEqual(
        openRoutes,
      );
    });

    it('opens another work in a screen of its own', async () => {
      await start({ user });
      await openLink('https://www.pixiv.net/artworks/123');
      await openLink('https://www.pixiv.net/artworks/456');

      expect(getScreens()).toEqual([
        [SCREENS.Main],
        [SCREENS.Detail, { illustId: '123' }],
        [SCREENS.Detail, { illustId: '456' }],
      ]);
    });

    it('does not stack a link that is already showing', async () => {
      await start({ user });
      await openLink('https://www.pixiv.net/artworks/123');
      await openLink('https://www.pixiv.net/artworks/123');
      await openLink('pixiv://illusts/123');

      expect(getScreens()).toEqual([
        [SCREENS.Main],
        [SCREENS.Detail, { illustId: '123' }],
      ]);
    });

    it.each([
      ['https://www.pixiv.net/artworks/1', SCREENS.Detail, { illustId: '1' }],
      ['https://www.pixiv.net/en/artworks/1', SCREENS.Detail, { illustId: '1' }],
      ['http://www.pixiv.net/artworks/1', SCREENS.Detail, { illustId: '1' }],
      ['http://www.pixiv.net/en/artworks/1', SCREENS.Detail, { illustId: '1' }],
      ['http://www.pixiv.net/en/users/2', SCREENS.UserDetail, { uid: '2' }],
      [
        'https://www.pixiv.net/member_illust.php?illust_id=1',
        SCREENS.Detail,
        { illust_id: '1' },
      ],
      [
        'https://www.pixiv.net/novel/show.php?id=3',
        SCREENS.NovelDetail,
        { id: '3' },
      ],
      ['pixiv://novels/3', SCREENS.NovelDetail, { novelId: '3' }],
    ])('understands %s', async (url, name, params) => {
      await start({ user });
      await openLink(url);

      expect(getScreens()).toEqual([[SCREENS.Main], [name, params]]);
    });
  });
});
