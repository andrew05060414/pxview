import React, { Component, createRef } from 'react';
import { View, Linking } from 'react-native';
import WebView from 'react-native-webview';
import ProgressBar from 'react-native-progress/Bar';
import { withTheme } from 'react-native-paper';
import BottomInset from './BottomInset';
import { globalStyles } from '../styles';

// The web view handles any other scheme itself, without asking this component.
const ORIGIN_WHITELIST = ['http://*', 'https://*', 'intent:*'];

class PXWebView extends Component {
  constructor(props) {
    super(props);
    this.state = {
      loading: false,
    };
  }

  webViewRef = createRef();

  handleOnLoadStart = ({ nativeEvent }) => {
    if (/^http:/i.test(nativeEvent.url)) {
      // Android loads a page without asking when a form posts to it, or when
      // the answer below takes too long.
      this.webViewRef.current?.stopLoading();
      return;
    }
    this.setState({
      loading: true,
    });
  };

  handleOnLoadEnd = () => {
    this.setState({
      loading: false,
    });
  };

  getIntentFallbackUrl = (url) => {
    if (!url || !/^intent:\/\//i.test(url)) {
      return null;
    }

    const [intentBody, intentMeta] = url.split('#Intent;');
    if (!intentBody || !intentMeta) {
      return null;
    }

    const pathWithQuery = intentBody.replace(/^intent:\/\//i, '');
    const schemeMatch = intentMeta.match(/(?:^|;)scheme=([^;]+)/i);
    if (!schemeMatch || !schemeMatch[1] || !pathWithQuery) {
      return null;
    }

    return `${schemeMatch[1]}://${pathWithQuery}`;
  };

  openExternalUrl = async (url) => {
    try {
      await Linking.openURL(url);
      return;
    } catch (error) {
      const fallbackUrl = this.getIntentFallbackUrl(url);
      if (fallbackUrl && fallbackUrl !== url) {
        try {
          // the check the web view makes for a direct link to this address
          if (await Linking.canOpenURL(fallbackUrl)) {
            await Linking.openURL(fallbackUrl);
          }
        } catch (fallbackError) {
          // noop: swallow to avoid breaking WebView render cycle
        }
      }
    }
  };

  handleOnShouldStartLoadWithRequest = (request) => {
    const { onShouldStartLoadWithRequest } = this.props;
    if (onShouldStartLoadWithRequest) {
      const shouldContinue = onShouldStartLoadWithRequest(request);
      if (!shouldContinue) {
        return false;
      }
    }

    const { url } = request;
    if (!url) {
      return true;
    }

    const normalizedUrl = url.toLowerCase();
    // An http page opens in the browser, which shows that it is not secure. The
    // Android network security config would let it load here. iOS also asks
    // about the frames of a page, those must not open the browser.
    const isWebUrl =
      (normalizedUrl.startsWith('http://') && request.isTopFrame === false) ||
      normalizedUrl.startsWith('https://') ||
      normalizedUrl.startsWith('about:blank') ||
      normalizedUrl.startsWith('data:');

    if (isWebUrl) {
      return true;
    }

    this.openExternalUrl(url);

    return false;
  };

  render() {
    const {
      source,
      theme,
      onShouldStartLoadWithRequest,
      ...otherProps
    } = this.props;
    const { loading } = this.state;
    return (
      <View
        style={[
          globalStyles.container,
          { backgroundColor: theme.colors.background },
        ]}
      >
        {loading && (
          <ProgressBar
            indeterminate
            borderRadius={0}
            width={null}
            useNativeDriver
          />
        )}
        <WebView
          ref={this.webViewRef}
          source={source}
          onLoadStart={this.handleOnLoadStart}
          onLoadEnd={this.handleOnLoadEnd}
          onShouldStartLoadWithRequest={
            this.handleOnShouldStartLoadWithRequest
          }
          originWhitelist={ORIGIN_WHITELIST}
          setSupportMultipleWindows={false}
          startInLoadingState
          {...otherProps}
        />
        <BottomInset />
      </View>
    );
  }
}

export default withTheme(PXWebView);
