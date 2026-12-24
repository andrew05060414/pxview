import React from 'react';
import { Linking } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import {
  createOnShouldStartLoadWithRequest,
  defaultOriginWhitelist,
} from 'react-native-webview/lib/WebViewShared';
import PXWebView from '../../src/components/PXWebView';

jest.mock('react-native-webview', () => 'WebView');
jest.mock('react-native-progress/Bar', () => 'ProgressBar');
jest.mock('react-native-paper', () => ({
  withTheme: (Component) => (props) => {
    const ReactLib = require('react');
    return ReactLib.createElement(Component, {
      ...props,
      theme: { colors: {} },
    });
  },
}));

const INTENT_LINK =
  'intent://illusts/1#Intent;scheme=pixiv;package=jp.pxv.android;end';

describe('PXWebView', () => {
  // Follows a link the way the installed react-native-webview does, and tells
  // whether the web view would load it.
  const follow = async (url, request) => {
    let tree;
    act(() => {
      tree = renderer.create(<PXWebView source={{ uri: 'https://a.b' }} />);
    });
    const {
      originWhitelist = defaultOriginWhitelist,
      onShouldStartLoadWithRequest,
    } = tree.root.findByType('WebView').props;
    const loadRequest = jest.fn();
    await act(async () => {
      createOnShouldStartLoadWithRequest(
        loadRequest,
        originWhitelist,
        onShouldStartLoadWithRequest,
      )({ nativeEvent: { url, lockIdentifier: 1, ...request } });
    });
    expect(loadRequest).toHaveBeenCalledTimes(1);
    return loadRequest.mock.calls[0][0];
  };

  // `schemes` are the ones an app is installed for.
  const installApps = (...schemes) => {
    const isKnown = (url) => schemes.includes(url.split(':')[0]);
    Linking.canOpenURL.mockImplementation(async (url) => isKnown(url));
    Linking.openURL.mockImplementation(async (url) => {
      if (!isKnown(url)) {
        throw new Error('No Activity found');
      }
    });
  };

  const getOpenedUrls = () =>
    Linking.openURL.mock.calls
      .map(([url]) => url)
      .filter((url) => !url.startsWith('intent:'));

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('opens the app link inside an intent link', async () => {
    installApps('pixiv');

    expect(await follow(INTENT_LINK)).toBe(false);
    expect(getOpenedUrls()).toEqual(['pixiv://illusts/1']);
  });

  it('opens nothing for an intent link without a matching app', async () => {
    installApps();

    expect(await follow(INTENT_LINK)).toBe(false);
    expect(getOpenedUrls()).toEqual([]);
  });

  it('opens the login callback once', async () => {
    installApps('pixiv');
    const url = 'pixiv://account/login?code=abc&via=login';

    expect(await follow(url)).toBe(false);
    expect(getOpenedUrls()).toEqual([url]);
  });

  it.each([
    'javascript:alert(1)',
    'file:///data/data/com.utopia.pxviewr/files/a',
    'data:text/html,<script>alert(1)</script>',
    'content://media/external/images/1',
    'intent:#Intent;action=android.settings.SETTINGS;end',
    'intent://a#Intent;scheme=file;end',
    'intent://a#Intent;scheme=javascript;end',
  ])('neither loads nor opens %s', async (url) => {
    installApps('pixiv');

    expect(await follow(url)).toBe(false);
    expect(getOpenedUrls()).toEqual([]);
  });

  it('loads an https page', async () => {
    installApps('pixiv', 'http', 'https');

    expect(await follow('https://a.b/c')).toBe(true);
    expect(getOpenedUrls()).toEqual([]);
  });

  it.each([undefined, { isTopFrame: true }])(
    'opens an http page in the browser (%j)',
    async (request) => {
      installApps('http', 'https');

      expect(await follow('http://a.b/c', request)).toBe(false);
      expect(getOpenedUrls()).toEqual(['http://a.b/c']);
    },
  );

  it('does not leave the page for an http frame', async () => {
    installApps('http', 'https');

    expect(await follow('http://a.b/c', { isTopFrame: false })).toBe(true);
    expect(getOpenedUrls()).toEqual([]);
  });
});
