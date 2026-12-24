import React, { Component } from 'react';
import {
  StyleSheet,
  DeviceEventEmitter,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { HeaderHeightContext } from '@react-navigation/elements';
import { connect } from 'react-redux';
import {
  isFirebaseConfigured,
  pushDatabaseValue,
  getDatabaseServerTimestamp,
} from '../../common/helpers/firebase';
import { withTheme, TextInput } from 'react-native-paper';
import DeviceInfo from 'react-native-device-info';
import * as RNLocalize from 'react-native-localize';
import OverlaySpinner from 'react-native-loading-spinner-overlay';
import { connectLocalization } from '../../components/Localization';
import HeaderSubmitButton from '../../components/HeaderSubmitButton';
import * as errorActionCreators from '../../common/actions/error';
import { Card, GlassBackground } from '../../components/GroupedList';
import Surface from '../../components/Surface';
import { TopInsetView } from '../../components/FloatingTop';
import HAS_LIQUID_GLASS from '../../common/helpers/liquidGlass';

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  input: {
    backgroundColor: 'transparent',
  },
  feedbackCard: {
    flex: 1,
    margin: 16,
    borderRadius: 22,
    overflow: 'hidden',
  },
  feedbackInput: {
    flex: 1,
    backgroundColor: 'transparent',
    textAlignVertical: 'top',
  },
});

class Feedback extends Component {
  static contextType = HeaderHeightContext;

  constructor(props) {
    super(props);
    const { user } = props;
    this.state = {
      feedback: '',
      email: user.mail_address || '',
      loading: false,
    };
  }

  componentDidMount() {
    this.setHeaderRight();
  }

  componentWillUnmount() {}

  setHeaderRight = () => {
    const {
      navigation: { setOptions },
    } = this.props;
    const { feedback } = this.state;
    setOptions({
      headerRight: () => (
        <HeaderSubmitButton
          onPress={this.handleOnSubmitFeedback}
          disabled={!feedback}
        />
      ),
    });
  };

  handleOnChangeFeedback = (text) => {
    this.setState(
      {
        feedback: text,
      },
      () => {
        this.setHeaderRight();
      },
    );
  };

  handleOnChangeEmail = (text) => {
    this.setState({
      email: text,
    });
  };

  handleOnSubmitFeedback = async () => {
    const {
      i18n,
      addError,
      navigation: { goBack },
    } = this.props;
    const { feedback, email } = this.state;
    Keyboard.dismiss();
    this.setState({ loading: true });
    const manufacturer = await DeviceInfo.getManufacturer();
    if (!isFirebaseConfigured()) {
      this.setState({ loading: false });
      addError(i18n.feedbackError);
      return;
    }
    pushDatabaseValue('feedback', {
      platform: DeviceInfo.getSystemName(),
      manufacturer,
      brand: DeviceInfo.getBrand(),
      model: DeviceInfo.getModel(),
      systemVersion: DeviceInfo.getSystemVersion(),
      appVersion: DeviceInfo.getVersion(),
      appBuildNumber: DeviceInfo.getBuildNumber(),
      locale: RNLocalize.getLocales()[0].languageTag,
      country: RNLocalize.getCountry(),
      createdAt: getDatabaseServerTimestamp(),
      feedback,
      email,
    })
      .then(() => {
        this.setState({ loading: false });
        goBack();
        DeviceEventEmitter.emit('showToast', i18n.feedbackSuccess);
      })
      .catch(() => {
        this.setState({ loading: false });
        addError(i18n.feedbackError);
      });
  };

  render() {
    const { i18n, theme } = this.props;
    const { feedback, email, loading } = this.state;
    return (
      <KeyboardAvoidingView
        // Android makes the whole app smaller while the keyboard is open
        enabled={Platform.OS === 'ios'}
        behavior="padding"
        // the glass header floats over the page and takes no space of its own
        keyboardVerticalOffset={HAS_LIQUID_GLASS ? 0 : this.context}
        style={[styles.container, { backgroundColor: theme.colors.background }]}
      >
        <GlassBackground />
        <TopInsetView style={styles.container}>
          <Card>
            <TextInput
              label={i18n.feedbackEmailOptional}
              placeholder={i18n.accountSettingsEmail}
              value={email}
              keyboardType="email-address"
              underlineColor="transparent"
              style={styles.input}
              onChangeText={this.handleOnChangeEmail}
            />
          </Card>
          <Surface style={styles.feedbackCard}>
            <TextInput
              label={i18n.feedback}
              placeholder={i18n.feedbackPlaceholder}
              multiline
              autoFocus
              underlineColor="transparent"
              style={[styles.feedbackInput, { color: theme.colors.text }]}
              onChangeText={this.handleOnChangeFeedback}
              value={feedback}
            />
          </Surface>
        </TopInsetView>
        <OverlaySpinner visible={loading} />
      </KeyboardAvoidingView>
    );
  }
}

export default withTheme(
  connectLocalization(
    connect(
      (state) => ({
        user: state.auth.user,
      }),
      errorActionCreators,
    )(Feedback),
  ),
);
