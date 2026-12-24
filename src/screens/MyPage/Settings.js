import React, { Component } from 'react';
import { Alert, DeviceEventEmitter, Linking } from 'react-native';
import { connect } from 'react-redux';
import RNFetchBlob from 'react-native-blob-util';
import { connectLocalization } from '../../components/Localization';
import {
  GroupedPage,
  ListGroup,
  rowChevron,
  rowIcon,
} from '../../components/GroupedList';
import PXListItem from '../../components/PXListItem';
import * as modalActionCreators from '../../common/actions/modal';
import { SCREENS, MODAL_TYPES } from '../../common/constants';

// One card for each group. A row with a chevron opens another page.
const settingsGroups = [
  [{ id: 'accountSettings', icon: 'person-circle-outline', opensPage: true }],
  [
    { id: 'readingSettings', icon: 'book-outline', opensPage: true },
    { id: 'saveImageSettings', icon: 'download-outline', opensPage: true },
    { id: 'initialScreenSettings', icon: 'phone-portrait-outline' },
    { id: 'likeButtonSettings', icon: 'heart-outline', opensPage: true },
    { id: 'lang', icon: 'language-outline' },
  ],
  [
    { id: 'trendingSearchSettings', icon: 'search-outline', opensPage: true },
    { id: 'tagHighlightSettings', icon: 'pricetag-outline', opensPage: true },
    { id: 'muteSettings', icon: 'volume-mute-outline', opensPage: true },
    { id: 'aiSettings', icon: 'sparkles-outline', opensPage: true },
  ],
  [
    { id: 'backup', icon: 'cloud-upload-outline', opensPage: true },
    { id: 'cacheClear', icon: 'trash-outline' },
  ],
  [
    { id: 'donations', icon: 'gift-outline', opensPage: true },
    { id: 'privacyPolicy', icon: 'shield-checkmark-outline', opensPage: true },
    { id: 'about', icon: 'information-circle-outline', opensPage: true },
  ],
];

class Settings extends Component {
  getLanguage = (lang) => {
    const zhIds = ['zh', 'zh-CN', 'zh-SG'];
    const zhHantIds = ['zh-TW', 'zh-HK', 'zh-MO'];
    if (zhIds.includes(lang)) {
      return 'zh';
    }
    if (zhHantIds.includes(lang)) {
      return 'zh-TW';
    }
    if (lang === 'ja') {
      return 'ja';
    }
    return 'en';
  };

  mapScreenName = (routeId) => {
    const { i18n } = this.props;
    switch (routeId) {
      case SCREENS.Recommended:
        return i18n.recommended;
      case SCREENS.RankingPreview:
      case SCREENS.Ranking:
        return i18n.ranking;
      case SCREENS.Trending:
        return i18n.search;
      case SCREENS.NewWorks:
        return i18n.newest;
      default:
        return '';
    }
  };

  mapLanguageName = (lang) => {
    switch (lang) {
      case 'ja':
        return '日本語';
      case 'zh':
        return '中文(简体)';
      case 'zh-TW':
      case 'zh-HK':
      case 'zh-MO':
        return '中文(繁體)';
      default:
        return 'English';
    }
  };

  handleOnPressInitialScreenSettings = () => {
    const { openModal, initialScreenId } = this.props;
    openModal(MODAL_TYPES.INITIAL_SCREEN_SETTINGS, {
      initialScreenId,
    });
  };

  handleOnPressLanguageSettings = () => {
    const { openModal, lang } = this.props;
    openModal(MODAL_TYPES.LANGUAGE_SETTINGS, {
      lang,
    });
  };

  handleOnPressListItem = (item) => {
    const {
      navigation: { navigate },
      i18n,
    } = this.props;
    switch (item.id) {
      case 'accountSettings': {
        navigate(SCREENS.AccountSettings);
        break;
      }
      case 'readingSettings': {
        navigate(SCREENS.ReadingSettings);
        break;
      }
      case 'saveImageSettings': {
        navigate(SCREENS.SaveImageSettings);
        break;
      }
      case 'initialScreenSettings': {
        this.handleOnPressInitialScreenSettings();
        break;
      }
      case 'likeButtonSettings': {
        navigate(SCREENS.LikeButtonSettings);
        break;
      }
      case 'muteSettings': {
        navigate(SCREENS.MuteSettings);
        break;
      }
      case 'trendingSearchSettings': {
        navigate(SCREENS.TrendingSearchSettings);
        break;
      }
      case 'tagHighlightSettings': {
        navigate(SCREENS.HighlightTagsSettings);
        break;
      }
      case 'backup': {
        navigate(SCREENS.Backup);
        break;
      }
      case 'aiSettings': {
        navigate(SCREENS.AISettings);
        break;
      }
      case 'lang': {
        this.handleOnPressLanguageSettings();
        break;
      }
      case 'privacyPolicy': {
        navigate(SCREENS.PrivacyPolicy);
        break;
      }
      case 'about': {
        navigate(SCREENS.About);
        break;
      }
      case 'donations': {
        Linking.openURL(
          `https://github.com/alphasp/pxview/blob/master/donations/${this.getLanguage(
            i18n.getLanguage(),
          )}.md`,
        );
        break;
      }
      case 'cacheClear': {
        Alert.alert(
          i18n.cacheClearConfirmation,
          null,
          [
            { text: i18n.cancel, style: 'cancel' },
            { text: i18n.ok, onPress: this.handleOnPressConfirmClearCache },
          ],
          { cancelable: false },
        );
        break;
      }
      default:
        break;
    }
  };

  handleOnPressConfirmClearCache = async () => {
    const { i18n } = this.props;
    const { dirs, exists, unlink } = RNFetchBlob.fs;
    try {
      const isCacheDirExists = await exists(dirs.CacheDir);
      if (isCacheDirExists) {
        await unlink(dirs.CacheDir);
      }
      DeviceEventEmitter.emit('showToast', i18n.cacheClearSuccess);
    } catch (err) {}
  };

  renderGroup = (group) => {
    const { i18n, initialScreenId, lang } = this.props;
    return (
      <ListGroup key={group[0].id}>
        {group.map((item) => {
          let description;
          if (item.id === 'initialScreenSettings') {
            description = this.mapScreenName(initialScreenId);
          } else if (item.id === 'lang') {
            description = this.mapLanguageName(lang);
          }
          return (
            <PXListItem
              key={item.id}
              title={i18n[item.id]}
              description={description}
              left={rowIcon(item.icon)}
              right={item.opensPage ? rowChevron : undefined}
              onPress={() => this.handleOnPressListItem(item)}
            />
          );
        })}
      </ListGroup>
    );
  };

  render() {
    return <GroupedPage>{settingsGroups.map(this.renderGroup)}</GroupedPage>;
  }
}

export default connectLocalization(
  connect(
    (state) => ({
      initialScreenId: state.initialScreenSettings.routeName,
      lang: state.i18n.lang,
    }),
    modalActionCreators,
  )(Settings),
);
