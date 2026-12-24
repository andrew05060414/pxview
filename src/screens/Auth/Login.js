import React, { useEffect, useState } from 'react';
import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import Loader from '../../components/Loader';
import PXWebView from '../../components/PXWebView';
import PKCE from '../../common/helpers/pkce';
import { tokenRequest } from '../../common/actions/auth';
import i18n from '../../common/helpers/i18n';
import { SCREENS } from '../../common/constants';

// Pixiv ends its login page with pixiv://account/login?code=...
const getLoginCode = (url) => {
  const [, code] =
    /^pixiv:\/\/account\/login\?(?:.*&)?code=([^&#]+)/.exec(url) || [];
  return code && decodeURIComponent(code);
};

const Login = ({ navigation, route }) => {
  const dispatch = useDispatch();
  const auth = useSelector((state) => state.auth);
  const [isRequested, setIsRequested] = useState(false);
  const pageUrl = route.params?.url;
  // The login callback replaces the params with { code }, so remember the page.
  const [url, setUrl] = useState(pageUrl);
  if (pageUrl && pageUrl !== url) {
    setUrl(pageUrl);
  }

  useEffect(() => {
    let isMounted = true;

    const handleLoginCallback = async () => {
      if (!route?.params?.code) {
        return;
      }

      const { codeVerifier } = await PKCE.getPKCE();

      if (isMounted) {
        dispatch(tokenRequest(route.params?.code, codeVerifier));
        setIsRequested(true);
      }
    };

    handleLoginCallback();

    return () => {
      isMounted = false;
    };
  }, [dispatch, route]);

  // On iOS the page opens in the system window, which shares the Google, Apple
  // and Pixiv logins of Safari. The web view inside the app cannot see them.
  const isSystemWindow = Platform.OS === 'ios';
  useEffect(() => {
    if (!isSystemWindow || !url) {
      return undefined;
    }
    let isMounted = true;

    const logInWithSystemWindow = async () => {
      let callbackUrl;
      try {
        callbackUrl = await NativeModules.PXWebAuth.start(url, 'pixiv');
      } catch (e) {
        callbackUrl = '';
      }
      if (!isMounted) {
        return;
      }

      const code = callbackUrl && getLoginCode(callbackUrl);
      if (code) {
        navigation.setParams({ code });
        return;
      }
      // null: the user closed the window
      if (callbackUrl !== null) {
        DeviceEventEmitter.emit('showToast', i18n.loginError);
      }
      navigation.popTo(SCREENS.Auth);
    };

    logInWithSystemWindow();

    return () => {
      isMounted = false;
    };
    // one window for each login page; the rest is read when it closes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSystemWindow, url]);

  // Nothing left to show: the system window is closed, or a callback from an
  // external browser left no page to try again on. Return to the login button.
  const isExchangeFailed = isRequested && !auth.loading && !auth.user;
  const isDeadEnd = url
    ? isSystemWindow && isExchangeFailed
    : !route.params?.code || isExchangeFailed;
  useEffect(() => {
    if (isDeadEnd) {
      navigation.popTo(SCREENS.Auth);
    }
  }, [isDeadEnd, navigation]);

  // Take the code from the page itself. As a link it would leave the app, and
  // if the official Pixiv app is installed, iOS may open that one instead.
  const handleOnShouldStartLoadWithRequest = (request) => {
    const code = getLoginCode(request.url);
    if (code) {
      navigation.setParams({ code });
    }
    return !code;
  };

  if (!url || isSystemWindow) {
    return <Loader />;
  }

  return (
    <PXWebView
      source={{
        uri: url,
      }}
      originWhitelist={['http://*', 'https://*', 'intent:*', 'pixiv://*']}
      onShouldStartLoadWithRequest={handleOnShouldStartLoadWithRequest}
    />
  );
};

export default Login;
