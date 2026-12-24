import React, { useEffect, useRef, useState } from 'react';
import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';
import { useDispatch, useSelector, useStore } from 'react-redux';
import Loader from '../../components/Loader';
import PXWebView from '../../components/PXWebView';
import PKCE from '../../common/helpers/pkce';
import { tokenRequest } from '../../common/actions/auth';
import i18n from '../../common/helpers/i18n';
import { SCREENS } from '../../common/constants';

const callbackPath = /^pixiv:\/\/account\/login(?:[?#]|$)/;

// Parse a single complete query, with no fragment or malformed field.
const parseQuery = (query) => {
  try {
    return query.split('&').map((field) => {
      const separator = field.indexOf('=');
      if (separator <= 0) throw new Error('Invalid query field');
      return [
        decodeURIComponent(field.slice(0, separator)),
        decodeURIComponent(field.slice(separator + 1)),
      ];
    });
  } catch {
    return undefined;
  }
};

const isUsableCode = (code) =>
  typeof code === 'string' &&
  Boolean(code.trim()) &&
  !/[\u0000-\u001f\u007f-\u009f]/.test(code);

// Pixiv ends its login page with pixiv://account/login?code=...
export const getLoginCode = (url) => {
  if (typeof url !== 'string') return undefined;
  const match = /^pixiv:\/\/account\/login\?([^#]+)$/.exec(url);
  const values = match && parseQuery(match[1]);
  if (!values) return undefined;
  const codes = values.filter(([key]) => key === 'code');
  if (values.some(([key]) => key === 'error') || codes.length !== 1) {
    return undefined;
  }
  const code = codes[0][1];
  return isUsableCode(code) ? code : undefined;
};

let nextAttempt = 0;
export const challengeFromUrl = (url) => {
  if (typeof url !== 'string') return undefined;
  const match = /^https:\/\/app-api\.pixiv\.net\/web\/v1\/login\?([^#]+)$/.exec(url);
  const values = match && parseQuery(match[1]);
  if (!values) return undefined;
  const challenges = values.filter(([key]) => key === 'code_challenge');
  const challenge = challenges[0]?.[1];
  return challenges.length === 1 && /^[A-Za-z0-9_-]+$/.test(challenge)
    ? challenge
    : undefined;
};

const Login = ({ navigation, route }) => {
  const dispatch = useDispatch();
  const store = useStore();
  const auth = useSelector((state) => state.auth);
  const [request, setRequest] = useState(null);
  const [ready, setReady] = useState(null);
  const pageUrl = route.params?.url;
  const [url, setUrl] = useState(pageUrl);
  const latest = useRef(null);
  const navigationRef = useRef(navigation);
  navigationRef.current = navigation;
  if (pageUrl && pageUrl !== url) {
    setUrl(pageUrl);
  }
  const isSystemWindow = Platform.OS === 'ios' && Boolean(url);

  // Own the verifier and all results for one page URL. Android can retry on
  // the same page; native session and external callbacks are separate paths.
  useEffect(() => {
    const attempt = {
      id: `login-${++nextAttempt}`,
      active: true,
      url,
      inFlight: false,
      requested: new Set(),
    };
    latest.current = attempt;
    // Read Redux synchronously at the exchange boundary: a previous route or
    // another mounted Login can have a request in the blocking auth saga.
    const rejectIfBusy = () => {
      const currentAuth = store.getState().auth;
      if (!currentAuth.loading && !currentAuth.user) return false;
      if (attempt.active) {
        attempt.active = false;
        DeviceEventEmitter.emit('showToast', i18n.loginError);
        navigationRef.current.popTo(SCREENS.Auth);
      }
      return true;
    };
    setRequest(null);
    setReady(null);
    const challenge = challengeFromUrl(url);
    const verifier = Promise.resolve().then(() => {
      if (url && !challenge) throw new Error('Missing login challenge');
      return PKCE.getPKCE(challenge);
    }).then((pkce) => {
      if (!pkce || typeof pkce.codeVerifier !== 'string' || !pkce.codeVerifier) {
        throw new Error('Missing PKCE verifier');
      }
      return pkce;
    });
    // A storage rejection is handled when this attempt tries to exchange.
    verifier.catch(() => {});
    if (url && !isSystemWindow) {
      verifier.then(() => {
        if (attempt.active && !rejectIfBusy()) setReady({ attempt, url });
      }).catch(() => {
        if (attempt.active) {
          DeviceEventEmitter.emit('showToast', i18n.loginError);
          navigationRef.current.popTo(SCREENS.Auth);
        }
      });
    }
    attempt.exchange = async (code) => {
      if (!attempt.active || attempt.inFlight || attempt.requested.has(code)) return;
      if (rejectIfBusy()) return;
      attempt.inFlight = true;
      try {
        const { codeVerifier } = await verifier;
        if (!attempt.active || rejectIfBusy()) return;
        if (typeof codeVerifier !== 'string' || !codeVerifier) {
          throw new Error('Missing PKCE verifier');
        }
        attempt.requested.add(code);
        dispatch(tokenRequest(code, codeVerifier));
        setRequest({ attempt, url });
      } catch {
        if (attempt.active) {
          attempt.inFlight = false;
          DeviceEventEmitter.emit('showToast', i18n.loginError);
          navigationRef.current.popTo(SCREENS.Auth);
        }
      }
    };

    if (isSystemWindow) {
      const open = async () => {
        try {
          // Check the matching PKCE snapshot before presenting the window.
          await verifier;
          if (!attempt.active || rejectIfBusy()) return;
          const callback = await NativeModules.PXWebAuth.start(
            url,
            'pixiv',
            attempt.id,
          );
          if (!attempt.active) return;
          if (callback === null) {
            navigationRef.current.popTo(SCREENS.Auth);
            return;
          }
          const code = getLoginCode(callback);
          if (!code) throw new Error('Invalid login callback');
          await attempt.exchange(code);
        } catch {
          if (attempt.active) {
            DeviceEventEmitter.emit('showToast', i18n.loginError);
            navigationRef.current.popTo(SCREENS.Auth);
          }
        }
      };
      open();
    }

    return () => {
      attempt.active = false;
      if (isSystemWindow) {
        try {
          Promise.resolve(NativeModules.PXWebAuth?.cancel(attempt.id)).catch(
            () => {},
          );
        } catch {
          // The attempt is already inactive.
        }
      }
    };
  }, [dispatch, isSystemWindow, store, url]);

  const callbackCode = route.params?.code;
  // A provider error takes precedence over a code, even if its value is empty.
  const hasExternalError =
    !isSystemWindow &&
    Object.prototype.hasOwnProperty.call(route.params || {}, 'error');
  useEffect(() => {
    if (hasExternalError) {
      const attempt = latest.current;
      if (attempt?.active) {
        attempt.active = false;
        DeviceEventEmitter.emit('showToast', i18n.loginError);
        navigationRef.current.popTo(SCREENS.Auth);
      }
      return;
    }
    if (!isSystemWindow && isUsableCode(callbackCode)) {
      latest.current?.exchange(callbackCode);
    }
  }, [callbackCode, hasExternalError, isSystemWindow]);

  const isExchangeFailed =
    request?.attempt === latest.current && request?.url === url &&
    !auth.loading && !auth.user;
  useEffect(() => {
    if (isExchangeFailed && request.attempt.active) {
      request.attempt.inFlight = false;
    }
  }, [isExchangeFailed, request]);
  const isDeadEnd = !hasExternalError && (url
    ? isSystemWindow && isExchangeFailed
    : !isUsableCode(callbackCode) || isExchangeFailed);
  useEffect(() => {
    if (isDeadEnd) navigationRef.current.popTo(SCREENS.Auth);
  }, [isDeadEnd]);

  const handleOnShouldStartLoadWithRequest = ({ url: nextUrl }) => {
    const code = getLoginCode(nextUrl);
    if (code && latest.current?.url === url) {
      latest.current.exchange(code);
    }
    // Never hand a malformed login callback to a different app.
    return !callbackPath.test(nextUrl);
  };

  if (!url || isSystemWindow || ready?.url !== url || ready?.attempt !== latest.current) {
    return <Loader />;
  }

  return (
    <PXWebView
      source={{ uri: url }}
      originWhitelist={['http://*', 'https://*', 'intent:*', 'pixiv://*']}
      onShouldStartLoadWithRequest={handleOnShouldStartLoadWithRequest}
    />
  );
};

export default Login;
