import React, { Component } from 'react';
import { View, StyleSheet, Image, Platform } from 'react-native';
import DeviceInfo from 'react-native-device-info';
import { Text } from 'react-native-paper';
import { connectLocalization } from '../../components/Localization';
import PXListItem from '../../components/PXListItem';
import {
  GroupedPage,
  ListGroup,
  rowChevron,
  rowIcon,
} from '../../components/GroupedList';
import openLink from '../../common/helpers/openLink';
import { appUpdater } from '../../common/helpers/appUpdater';

const appStoreUrl = '';
const googlePlayUrl =
  'https://play.google.com/store/apps/details?id=com.utopia.pxviewr';
const sourceUrl = 'https://github.com/alphasp/pxview';

const styles = StyleSheet.create({
  logoContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: {
    width: 100,
    height: 100,
  },
  nameContainer: {
    flexDirection: 'row',
  },
  name: {
    fontSize: 20,
  },
});

const buildList = () =>
  [
    {
      id: 'checkForUpdates',
      title: 'checkForUpdates',
      icon: 'cloud-download-outline',
      androidOnly: true,
    },
    {
      id: 'contactUs',
      title: 'contactUs',
      icon: 'mail-outline',
    },
    {
      id: 'rateApp',
      title: 'rateApp',
      icon: 'star-outline',
    },
    {
      id: 'sourceCode',
      title: 'sourceCode',
      subtitle: sourceUrl,
      icon: 'logo-github',
    },
  ].filter(
    ({ id, androidOnly }) =>
      (!androidOnly || Platform.OS === 'android') &&
      (id !== 'rateApp' || Platform.OS !== 'ios' || appStoreUrl),
  );

class About extends Component {
  handleOnPressListItem = (item) => {
    const { i18n } = this.props;
    switch (item.id) {
      case 'checkForUpdates': {
        appUpdater.checkForUpdates({
          manual: true,
          messages: {
            upToDate: i18n.updateUpToDate,
            checkFailed: i18n.updateCheckFailed,
            rateLimited: i18n.updateRateLimited,
            noCompatibleApk: i18n.updateNoCompatibleApk,
          },
        });
        break;
      }
      case 'contactUs': {
        this.openUrl('mailto:gmerudotcom@gmail.com?subject=About PxView R');
        break;
      }
      case 'rateApp': {
        this.openUrl(Platform.OS === 'ios' ? appStoreUrl : googlePlayUrl);
        break;
      }
      case 'sourceCode': {
        this.openUrl(sourceUrl);
        break;
      }
      default:
        break;
    }
  };

  openUrl = (url) => {
    openLink(url);
  };

  render() {
    const { i18n } = this.props;
    return (
      <GroupedPage>
        <View style={styles.logoContainer}>
          <Image
            source={require('../../images/logo.png')} // eslint-disable-line global-require
            style={styles.logo}
          />
          <View style={styles.nameContainer}>
            <Text style={styles.name}>PxView R v{DeviceInfo.getVersion()}</Text>
          </View>
        </View>
        <ListGroup>
          {buildList().map((item) => (
            <PXListItem
              key={item.id}
              title={
                item.id === 'checkForUpdates'
                  ? i18n.checkForUpdates || 'Check for updates'
                  : i18n.formatString(
                      i18n[item.title],
                      Platform.OS === 'ios' ? 'App Store' : 'Google Play',
                    )
              }
              left={rowIcon(item.icon)}
              right={rowChevron}
              onPress={() => this.handleOnPressListItem(item)}
              description={
                item.id === 'checkForUpdates'
                  ? `v${DeviceInfo.getVersion()}`
                  : item.subtitle
              }
            />
          ))}
        </ListGroup>
      </GroupedPage>
    );
  }
}

export default connectLocalization(About);
