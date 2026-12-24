import React from 'react';
import { Linking, Modal, NativeModules, Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { Provider } from 'react-redux';
import { applyMiddleware, combineReducers, createStore } from 'redux';
import createSagaMiddleware from 'redux-saga';
import App from '../../src/screens/App/App';
import PXSnackbar from '../../src/components/PXSnackbar';
import PXWebView from '../../src/components/PXWebView';
import authReducer from '../../src/common/reducers/auth';
import { rehydrateSuccess } from '../../src/common/actions/auth';
import { watchLoginRequest } from '../../src/common/sagas/auth';
import pixiv from '../../src/common/helpers/apiClient';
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
      ReactLib.createElement(Stack.Screen, {
        name: names.Main,
        component: Main,
      }),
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
  const { default: Auth } = jest.requireActual('../../src/screens/Auth/Auth');
  return (props) => {
    mockRootNavigation = props.navigation;
    return ReactLib.createElement(
      'Auth',
      null,
      ReactLib.createElement(Auth, props),
    );
  };
});
jest.mock('../../src/screens/Auth/SignUp', () => 'SignUp');
jest.mock('../../src/screens/MyPage/PrivacyPolicy', () => 'PrivacyPolicy');
jest.mock('../../src/components/PXWebView', () => 'PXWebView');
jest.mock('../../src/components/Loader', () => 'Loader');
jest.mock('../../src/containers/WalkthroughIllustList', () => 'Walkthrough');
jest.mock('../../src/containers/ModalRoot', () => 'ModalRoot');
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Content) => (props) => {
    const ReactLib = require('react');
    return ReactLib.createElement(Content, { ...props, i18n: {} });
  },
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
jest.mock('../../src/common/helpers/i18n', () => ({
  loginError: 'Login failed',
}));
jest.mock('../../src/common/helpers/apiClient', () => ({
  tokenRequest: jest.fn(),
}));
jest.mock('../../src/common/helpers/pkce', () => ({
  getPKCE: async () => ({ codeVerifier: 'verifier' }),
}));

const LOGIN_PAGE = 'https://app-api.pixiv.net/web/v1/login?code_challenge=c';
const session = {
  user: { id: '1', name: 'U' },
  access_token: 'at',
  refresh_token: 'rt',
  expires_in: 3600,
};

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
    const sagaMiddleware = createSagaMiddleware();
    const store = createStore(
      combineReducers({
        auth: authReducer,
        modal: (state = {}) => state,
        theme: (state = { name: THEME_TYPES.LIGHT }) => state,
        initialScreenSettings: (state = {}) => state,
      }),
      { auth: { user, loading: false } },
      applyMiddleware(sagaMiddleware),
    );
    sagaMiddleware.run(watchLoginRequest);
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

  const getPages = () =>
    app.root.findAllByType(PXWebView).map(({ props }) => props.source.uri);

  const getMessages = () =>
    app.root
      .findByType(PXSnackbar)
      .findAll(({ type }) => type === 'Text')
      .map(({ props }) => props.children);

  const isSpinning = () =>
    app.root.findAllByType(Modal).some(({ props }) => props.visible);

  beforeEach(() => {
    pixiv.tokenRequest.mockReset();
  });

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
      [
        'https://www.pixiv.net/en/artworks/1',
        SCREENS.Detail,
        { illustId: '1' },
      ],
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

  describe('for the login', () => {
    let endExchange;

    beforeEach(() => {
      pixiv.tokenRequest.mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            endExchange = (response) =>
              act(async () => {
                if (response) {
                  resolve(response);
                } else {
                  reject(new Error('Network request failed'));
                }
              });
          }),
      );
    });

    describe('Android web view', () => {
      beforeEach(() => jest.replaceProperty(Platform, 'OS', 'android'));
      afterEach(() => jest.restoreAllMocks());

      it('keeps the login page while the code is exchanged once', async () => {
        await start();
        await openScreen(SCREENS.Login, { url: LOGIN_PAGE });
        await openLink('pixiv://account/login?code=abc&via=login');
  
        expect(getPages()).toEqual([LOGIN_PAGE]);
        expect(pixiv.tokenRequest.mock.calls).toEqual([['abc', 'verifier']]);
  
        await endExchange(session);
  
        expect(pixiv.tokenRequest).toHaveBeenCalledTimes(1);
        expect(app.root.findAllByType('Auth')).toHaveLength(0);
        expect(getScreens()).toEqual([[SCREENS.Main]]);
      });

      it('exchanges a code once when its callback arrives twice', async () => {
        await start();
        await openScreen(SCREENS.Login, { url: LOGIN_PAGE });
        await openLink('pixiv://account/login?code=abc&via=login');
        await openLink('pixiv://account/login?code=abc&via=login');
        await endExchange(session);
  
        expect(pixiv.tokenRequest).toHaveBeenCalledTimes(1);
        expect(getScreens()).toEqual([[SCREENS.Main]]);
      });

      it('does not dispatch a second callback while an exchange is pending', async () => {
        await start();
        await openScreen(SCREENS.Login, { url: LOGIN_PAGE });
        await openLink('pixiv://account/login?code=abc');
        const openCallback = (code) => act(async () => {
          app.root.findByType(PXWebView).props.onShouldStartLoadWithRequest({
            url: 'pixiv://account/login?code=' + code,
          });
        });
        await openCallback('def');
        expect(pixiv.tokenRequest.mock.calls).toEqual([['abc', 'verifier']]);
        await endExchange();
        await openCallback('def');
        expect(pixiv.tokenRequest.mock.calls).toEqual([
          ['abc', 'verifier'],
          ['def', 'verifier'],
        ]);
        await endExchange(session);
        expect(getScreens()).toEqual([[SCREENS.Main]]);
      });

      it('rejects a new Login route while the old exchange is pending', async () => {
        await start();
        await openScreen(SCREENS.Login, { url: LOGIN_PAGE });
        await openLink('pixiv://account/login?code=abc');
        await openScreen(SCREENS.Login, { url: LOGIN_PAGE + '2' });
        expect(getScreens()).toEqual([[SCREENS.Auth]]);
        expect(pixiv.tokenRequest.mock.calls).toEqual([['abc', 'verifier']]);
        await endExchange();
      });

      it('can try again on the same page after a failure', async () => {
        await start();
        await openScreen(SCREENS.Login, { url: LOGIN_PAGE });
        await openLink('pixiv://account/login?code=abc&via=login');
        await endExchange();
  
        expect(getPages()).toEqual([LOGIN_PAGE]);
  
        await openLink('pixiv://account/login?code=def&via=login');
        expect(getPages()).toEqual([LOGIN_PAGE]);
        expect(pixiv.tokenRequest.mock.calls).toEqual([
          ['abc', 'verifier'],
          ['def', 'verifier'],
        ]);
  
        await endExchange(session);
        expect(getScreens()).toEqual([[SCREENS.Main]]);
      });

      it('says so when the login fails, once the spinner is gone', async () => {
        await start();
        await openScreen(SCREENS.Login, { url: LOGIN_PAGE });
        await openLink('pixiv://account/login?code=abc&via=login');
        expect(isSpinning()).toBe(true);
        expect(getMessages()).toEqual([]);
  
        await endExchange();
        expect(isSpinning()).toBe(false);
        expect(getMessages()).toEqual(['Login failed']);
      });

      it('says nothing when the login works', async () => {
        await start();
        await openScreen(SCREENS.Login, { url: LOGIN_PAGE });
        await openLink('pixiv://account/login?code=abc&via=login');
        await endExchange(session);
  
        expect(getMessages()).toEqual([]);
      });

      it('shows the page of the latest PKCE challenge', async () => {
        await start();
        await openScreen(SCREENS.Login, { url: LOGIN_PAGE });
        await act(async () => {
          mockRootNavigation.navigate(SCREENS.Login, { url: `${LOGIN_PAGE}2` });
        });
  
        expect(getPages()).toEqual([`${LOGIN_PAGE}2`]);
      });

    });


    describe('iOS system login', () => {
      beforeEach(() => {
        jest.replaceProperty(Platform, 'OS', 'ios');
        NativeModules.PXWebAuth = {
          start: jest.fn(async () => 'pixiv://account/login?code=abc'),
          cancel: jest.fn(),
        };
      });
      afterEach(() => {
        delete NativeModules.PXWebAuth;
        jest.restoreAllMocks();
      });

      it('exchanges exactly once and opens Main after success', async () => {
        await start();
        await openScreen(SCREENS.Login, { url: LOGIN_PAGE });
        expect(getPages()).toEqual([]);
        expect(pixiv.tokenRequest.mock.calls).toEqual([['abc', 'verifier']]);
        await endExchange(session);
        expect(getScreens()).toEqual([[SCREENS.Main]]);
        expect(getMessages()).toEqual([]);
      });

      it('returns to Auth and shows failure after exchange fails', async () => {
        await start();
        await openScreen(SCREENS.Login, { url: LOGIN_PAGE });
        await endExchange();
        expect(getScreens()).toEqual([[SCREENS.Auth]]);
        expect(getMessages()).toEqual(['Login failed']);
      });
    });

    describe.each(['android', 'ios'])('external callback on %s', (os) => {
      beforeEach(() => jest.replaceProperty(Platform, 'OS', os));
      afterEach(() => jest.restoreAllMocks());

      it.each([
        ['starts the app', true],
        ['returns to the app', false],
      ])('logs in when an external browser %s', async (_name, isColdStart) => {
        const url = 'pixiv://account/login?code=abc&via=login';
        await start({ initialUrl: isColdStart ? url : undefined });
        if (!isColdStart) {
          await openLink(url);
        }
  
        expect(pixiv.tokenRequest.mock.calls).toEqual([['abc', 'verifier']]);
        expect(app.root.findAllByType(PXWebView)).toHaveLength(0);
  
        await endExchange(session);
        expect(pixiv.tokenRequest).toHaveBeenCalledTimes(1);
        expect(getScreens()).toEqual([[SCREENS.Main]]);
      });

      it.each([
        ['starts the app', true],
        ['returns to the app', false],
      ])(
        'returns to the login screen when that fails after it %s',
        async (_name, isColdStart) => {
          const url = 'pixiv://account/login?code=abc&via=login';
          await start({ initialUrl: isColdStart ? url : undefined });
          if (!isColdStart) {
            await openLink(url);
          }
          await endExchange();
  
          expect(getScreens()).toEqual([[SCREENS.Auth]]);
          expect(getMessages()).toEqual(['Login failed']);
          expect(pixiv.tokenRequest).toHaveBeenCalledTimes(1);
        },
      );

      it.each([
        ['error=access_denied&code=abc', true],
        ['error=access_denied&code=abc', false],
        ['error=&code=abc', true],
        ['error=&code=abc', false],
        ['error=access_denied', true],
      ])('rejects provider error %s (cold start: %s)', async (query, isColdStart) => {
        const url = 'pixiv://account/login?' + query;
        await start({ initialUrl: isColdStart ? url : undefined });
        if (!isColdStart) {
          await openLink(url);
        }

        expect(pixiv.tokenRequest).not.toHaveBeenCalled();
        expect(getScreens()).toEqual([[SCREENS.Auth]]);
        expect(getMessages()).toEqual(['Login failed']);
      });

      it('shows the login screen for a callback without a code', async () => {
        await start({ initialUrl: 'pixiv://account/login' });
  
        expect(getScreens()).toEqual([[SCREENS.Auth]]);
        expect(getMessages()).toEqual([]);
        expect(pixiv.tokenRequest).not.toHaveBeenCalled();
      });
    });
  });
});
