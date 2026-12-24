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

const list = [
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
].filter(({ id }) => id !== 'rateApp' || Platform.OS !== 'ios' || appStoreUrl);

class About extends Component {
  handleOnPressListItem = (item) => {
    switch (item.id) {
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
          {list.map((item) => (
            <PXListItem
              key={item.id}
              title={i18n.formatString(
                i18n[item.title],
                Platform.OS === 'ios' ? 'App Store' : 'Google Play',
              )}
              left={rowIcon(item.icon)}
              right={rowChevron}
              onPress={() => this.handleOnPressListItem(item)}
              description={item.subtitle}
            />
          ))}
        </ListGroup>
      </GroupedPage>
    );
  }
}

export default connectLocalization(About);
