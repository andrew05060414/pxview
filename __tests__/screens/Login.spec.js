import React from 'react';
import { DeviceEventEmitter, Linking, NativeModules, Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import {
  createOnShouldStartLoadWithRequest,
  defaultOriginWhitelist,
} from 'react-native-webview/lib/WebViewShared';
import Login, { challengeFromUrl, getLoginCode } from '../../src/screens/Auth/Login';
import PKCE from '../../src/common/helpers/pkce';
import { tokenRequest } from '../../src/common/actions/auth';
import { SCREENS } from '../../src/common/constants';
import i18n from '../../src/common/helpers/i18n';

const mockDispatch = jest.fn();
const mockStore = { getState: jest.fn(() => ({ auth: {} })) };
jest.mock('react-redux', () => ({
  useDispatch: () => mockDispatch,
  useStore: () => mockStore,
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
  getPKCE: jest.fn(async () => ({ codeVerifier: 'verifier' })),
}));

const loginUrl = 'https://app-api.pixiv.net/web/v1/login?code_challenge=c&client=pixiv-android';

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
    NativeModules.PXWebAuth = {
      start: jest.fn(async () => callbackUrl),
      cancel: jest.fn(),
    };
    await act(async () => {
      tree = renderer.create(<LoginScreen />);
    });
  };

  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    mockDispatch.mockClear();
    mockPopTo.mockClear();
    mockStore.getState.mockReturnValue({ auth: {} });
  });

  afterEach(async () => {
    if (tree) await act(async () => tree.unmount());
    tree = undefined;
    delete NativeModules.PXWebAuth;
    jest.restoreAllMocks();
  });

  // the store here never gets a user, so the exchange counts as failed
  it('logs in through the system window and does not get stuck', async () => {
    await openLogin('pixiv://account/login?code=a-b_c%2B1&via=login');

    expect(NativeModules.PXWebAuth.start).toHaveBeenCalledWith(
      loginUrl,
      'pixiv',
      expect.any(String),
    );
    expect(tree.root.findAllByType('WebView')).toHaveLength(0);
    expect(mockDispatch).toHaveBeenCalledWith(
      tokenRequest('a-b_c+1', 'verifier'),
    );
    expect(mockPopTo).toHaveBeenCalledWith(SCREENS.Auth);
  });

  it('returns to the login button for malformed or ambiguous callbacks', async () => {
    await openLogin('pixiv://account/login?code=%');
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(mockPopTo).toHaveBeenCalledWith(SCREENS.Auth);
  });

  it('fails before presenting when PKCE cannot be read', async () => {
    PKCE.getPKCE.mockRejectedValueOnce(new Error('synthetic storage error'));
    await openLogin(null);
    expect(NativeModules.PXWebAuth.start).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(mockPopTo).toHaveBeenCalledWith(SCREENS.Auth);
  });

  it('does not open a system session while a previous exchange is busy', async () => {
    mockStore.getState.mockReturnValue({ auth: { loading: true } });
    await openLogin('pixiv://account/login?code=new');
    expect(NativeModules.PXWebAuth.start).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(mockPopTo).toHaveBeenCalledWith(SCREENS.Auth);
  });

  it('cancels the matching native attempt on unmount and ignores its late callback', async () => {
    let resolveCallback;
    NativeModules.PXWebAuth = {
      start: jest.fn(() => new Promise((resolve) => {
        resolveCallback = resolve;
      })),
      cancel: jest.fn(),
    };
    await act(async () => {
      tree = renderer.create(<LoginScreen />);
    });
    expect(NativeModules.PXWebAuth.start).toHaveBeenCalledTimes(1);
    const attemptId = NativeModules.PXWebAuth.start.mock.calls[0][2];
    expect(attemptId).toEqual(expect.any(String));

    await act(async () => tree.unmount());
    tree = undefined;
    expect(NativeModules.PXWebAuth.cancel).toHaveBeenCalledTimes(1);
    expect(NativeModules.PXWebAuth.cancel).toHaveBeenCalledWith(attemptId);
    const emit = jest.spyOn(DeviceEventEmitter, 'emit');
    await act(async () => resolveCallback('pixiv://account/login?code=late'));
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(mockPopTo).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalledWith('showToast', expect.anything());
  });

  it('shows only a generic login error when native start rejects', async () => {
    const emit = jest.spyOn(DeviceEventEmitter, 'emit');
    NativeModules.PXWebAuth = {
      start: jest.fn(async () => {
        throw new Error('synthetic native failure containing callback details');
      }),
      cancel: jest.fn(),
    };
    await act(async () => {
      tree = renderer.create(<LoginScreen />);
    });
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(mockPopTo).toHaveBeenCalledWith(SCREENS.Auth);
    expect(emit.mock.calls.filter(([event]) => event === 'showToast')).toEqual([
      ['showToast', i18n.loginError],
    ]);
  });

  it('returns to the login button when the window is closed', async () => {
    await openLogin(null);

    expect(mockDispatch).not.toHaveBeenCalled();
    expect(mockPopTo).toHaveBeenCalledWith(SCREENS.Auth);
  });
});

  
// Exercise the actual parser rather than relying on native callback validity.
describe('login callback parser', () => {
  it.each([
    'pixiv://account/login?code=%',
    'pixiv://account/login?code=%00',
    'pixiv://account/login?code=%20%20',
    'pixiv://account/login?code=ok&malformed',
    'pixiv://account/login?code=%E0%A4%A',
    'pixiv://account/login?code=a&code=b',
    'pixiv://account/login?code=a&%63ode=b',
    'pixiv://account/login?error=access_denied&code=a',
    'pixiv://account/login?via=login#&code=a',
    'pixiv://illusts/123?code=a',
  ])('rejects malformed or ambiguous callback %s', (value) => {
    expect(getLoginCode(value)).toBeUndefined();
  });
  it('decodes the valid code exactly once', () => {
    expect(getLoginCode('pixiv://account/login?code=a%2Bb&via=login')).toBe('a+b');
  });
});

  it.each([
    'https://app-api.pixiv.net/web/v1/login?x=1#&code_challenge=c',
    'https://app-api.pixiv.net/web/v1/login?code_challenge=a&code_challenge=b',
    'https://example.invalid/web/v1/login?code_challenge=c',
    'https://app-api.pixiv.net/web/v1/login?code_challenge=c&bad',
  ])('rejects ambiguous or foreign PKCE URL %s', (url) => {
    expect(challengeFromUrl(url)).toBeUndefined();
  });
  it('extracts the unique challenge from the Pixiv HTTPS URL', () => {
    expect(challengeFromUrl(loginUrl)).toBe('c');
  });
