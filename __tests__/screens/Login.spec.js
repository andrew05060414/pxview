import React from 'react';
import { Linking, NativeModules, Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import {
  createOnShouldStartLoadWithRequest,
  defaultOriginWhitelist,
} from 'react-native-webview/lib/WebViewShared';
import Login from '../../src/screens/Auth/Login';
import { tokenRequest } from '../../src/common/actions/auth';
import { SCREENS } from '../../src/common/constants';

const mockDispatch = jest.fn();
jest.mock('react-redux', () => ({
  useDispatch: () => mockDispatch,
  useSelector: (selector) => selector({ auth: {} }),
}));
jest.mock('react-native-webview', () => 'WebView');
jest.mock('react-native-progress/Bar', () => 'ProgressBar');
jest.mock('react-native-paper', () => ({
  withTheme: (Component) => (props) =>
    <Component {...props} theme={{ colors: {} }} />,
}));
jest.mock('../../src/styles', () => ({
  globalStyles: {},
  globalStyleVariables: {},
}));
jest.mock('../../src/common/helpers/pkce', () => ({
  getPKCE: async () => ({ codeVerifier: 'verifier' }),
}));

const loginUrl = 'https://app-api.pixiv.net/web/v1/login?client=pixiv-android';

const mockPopTo = jest.fn();

const LoginScreen = () => {
  const [params, setParams] = React.useState({ url: loginUrl });
  const navigation = {
    popTo: mockPopTo,
    setParams: (changes) => setParams((old) => ({ ...old, ...changes })),
  };
  const route = React.useMemo(() => ({ params }), [params]);
  return <Login route={route} navigation={navigation} />;
};

describe('Login in the web view', () => {
  let tree;
  let loadRequest;

  // what react-native-webview does when the page wants to open a URL
  const openInPage = async (url) => {
    const { originWhitelist = defaultOriginWhitelist, ...props } =
      tree.root.findByType('WebView').props;
    loadRequest = jest.fn();
    await act(async () => {
      createOnShouldStartLoadWithRequest(
        loadRequest,
        originWhitelist,
        props.onShouldStartLoadWithRequest,
      )({ nativeEvent: { url, lockIdentifier: 1 } });
    });
  };

  beforeEach(async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    mockDispatch.mockClear();
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await act(async () => {
      tree = renderer.create(<LoginScreen />);
    });
  });

  afterEach(async () => {
    await act(async () => tree.unmount());
    jest.restoreAllMocks();
  });

  it('logs in with the code from the page and does not leave the app', async () => {
    await openInPage('pixiv://account/login?code=a-b_c%2B1&via=login');

    expect(loadRequest).toHaveBeenCalledWith(false, expect.anything(), 1);
    expect(Linking.openURL).not.toHaveBeenCalled();
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    expect(mockDispatch).toHaveBeenCalledWith(
      tokenRequest('a-b_c+1', 'verifier'),
    );
  });

  it('keeps web pages in the page', async () => {
    await openInPage('https://accounts.pixiv.net/login?code=1');

    expect(loadRequest).toHaveBeenCalledWith(true, expect.anything(), 1);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('still opens other app links outside', async () => {
    await openInPage('pixiv://illusts/123');

    expect(loadRequest).toHaveBeenCalledWith(false, expect.anything(), 1);
    expect(Linking.openURL).toHaveBeenCalledWith('pixiv://illusts/123');
    expect(mockDispatch).not.toHaveBeenCalled();
  });
});

describe('Login on iOS', () => {
  let tree;

  const openLogin = async (callbackUrl) => {
    NativeModules.PXWebAuth = { start: jest.fn(async () => callbackUrl) };
    await act(async () => {
      tree = renderer.create(<LoginScreen />);
    });
  };

  beforeEach(() => {
    mockDispatch.mockClear();
    mockPopTo.mockClear();
  });

  afterEach(async () => {
    await act(async () => tree.unmount());
    delete NativeModules.PXWebAuth;
  });

  // the store here never gets a user, so the exchange counts as failed
  it('logs in through the system window and does not get stuck', async () => {
    await openLogin('pixiv://account/login?code=a-b_c%2B1&via=login');

    expect(NativeModules.PXWebAuth.start).toHaveBeenCalledWith(
      loginUrl,
      'pixiv',
    );
    expect(tree.root.findAllByType('WebView')).toHaveLength(0);
    expect(mockDispatch).toHaveBeenCalledWith(
      tokenRequest('a-b_c+1', 'verifier'),
    );
    expect(mockPopTo).toHaveBeenCalledWith(SCREENS.Auth);
  });

  it('returns to the login button when the window is closed', async () => {
    await openLogin(null);

    expect(mockDispatch).not.toHaveBeenCalled();
    expect(mockPopTo).toHaveBeenCalledWith(SCREENS.Auth);
  });
});
