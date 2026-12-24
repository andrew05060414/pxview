import React from 'react';
import { Linking } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import {
  createOnShouldStartLoadWithRequest,
  defaultOriginWhitelist,
} from 'react-native-webview/lib/WebViewShared';
import Login from '../../src/screens/Auth/Login';
import { tokenRequest } from '../../src/common/actions/auth';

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
jest.mock('../../src/styles', () => ({ globalStyles: {} }));
jest.mock('../../src/common/helpers/pkce', () => ({
  getPKCE: async () => ({ codeVerifier: 'verifier' }),
}));

const loginUrl = 'https://app-api.pixiv.net/web/v1/login?client=pixiv-android';

const LoginScreen = () => {
  const [params, setParams] = React.useState({ url: loginUrl });
  const navigation = {
    setParams: (changes) => setParams((old) => ({ ...old, ...changes })),
  };
  const route = React.useMemo(() => ({ params }), [params]);
  return <Login route={route} navigation={navigation} />;
};

describe('Login', () => {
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
