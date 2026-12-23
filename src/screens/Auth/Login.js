import React, { useEffect } from 'react';
import { useDispatch } from 'react-redux';
import PXWebView from '../../components/PXWebView';
import PKCE from '../../common/helpers/pkce';
import { tokenRequest } from '../../common/actions/auth';

// Pixiv ends its login page with pixiv://account/login?code=...
const getLoginCode = (url) => {
  const [, code] =
    /^pixiv:\/\/account\/login\?(?:.*&)?code=([^&#]+)/.exec(url) || [];
  return code && decodeURIComponent(code);
};

const Login = ({ navigation, route }) => {
  const dispatch = useDispatch();
  const { url } = route.params;

  useEffect(() => {
    let isMounted = true;

    const handleLoginCallback = async () => {
      if (!route?.params?.code) {
        return;
      }

      const { codeVerifier } = await PKCE.getPKCE();

      if (isMounted) {
        dispatch(tokenRequest(route.params?.code, codeVerifier));
      }
    };

    handleLoginCallback();

    return () => {
      isMounted = false;
    };
  }, [dispatch, route]);

  // Take the code from the page itself. As a link it would leave the app, and
  // if the official Pixiv app is installed, iOS may open that one instead.
  const handleOnShouldStartLoadWithRequest = (request) => {
    const code = getLoginCode(request.url);
    if (code) {
      navigation.setParams({ code });
    }
    return !code;
  };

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
