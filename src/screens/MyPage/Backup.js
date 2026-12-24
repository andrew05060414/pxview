import React from 'react';
import {
  ScrollView,
  Alert,
  DeviceEventEmitter,
  NativeModules,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { useTheme } from 'react-native-paper';
import DeviceInfo from 'react-native-device-info';
import moment from 'moment';
import { useLocalization } from '../../components/Localization';
import EventSettings from './EventSettings';
import BottomInset from '../../components/BottomInset';
import { TopInsetList } from '../../components/FloatingTop';
import PXListItem from '../../components/PXListItem';
import { globalStyles } from '../../styles';
import { parseAndValidateBackup } from '../../common/helpers/backupParser';
import {
  restoreReadingSettings,
  restoreSaveImageSettings,
  restoreInitialScreenSettings,
  restoreLikeButtonSettings,
  restoreTrendingSearchSettings,
  restoreMuteSettings,
  restoreHighlightTags,
  restoreMuteTags,
  restoreMuteUsers,
  restoreNovelSettings,
  restoreNovelRankingSettings,
  restoreSearchHistory,
  restoreTheme,
} from '../../common/actions/dataBackup';

export const MAX_BACKUP_BYTES = 20 * 1024 * 1024;

export const utf8ByteLength = (value) => {
  let bytes = 0;
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    bytes +=
      codePoint <= 0x7f ? 1 : codePoint <= 0x7ff ? 2 : codePoint <= 0xffff ? 3 : 4;
  }
  return bytes;
};

const RESTORE_ACTION_MAP = {
  readingSettings: restoreReadingSettings,
  saveImageSettings: restoreSaveImageSettings,
  initialScreenSettings: restoreInitialScreenSettings,
  likeButtonSettings: restoreLikeButtonSettings,
  trendingSearchSettings: restoreTrendingSearchSettings,
  highlightTags: restoreHighlightTags,
  muteSettings: restoreMuteSettings,
  muteTags: restoreMuteTags,
  muteUsers: restoreMuteUsers,
  novelSettings: restoreNovelSettings,
  novelRankingSettings: restoreNovelRankingSettings,
  searchHistory: restoreSearchHistory,
  theme: restoreTheme,
};

const Backup = () => {
  const dispatch = useDispatch();
  const readingSettings = useSelector((state) => state.readingSettings);
  const saveImageSettings = useSelector((state) => state.saveImageSettings);
  const initialScreenSettings = useSelector(
    (state) => state.initialScreenSettings,
  );
  const likeButtonSettings = useSelector((state) => state.likeButtonSettings);
  const trendingSearchSettings = useSelector(
    (state) => state.trendingSearchSettings,
  );
  const highlightTags = useSelector((state) => state.highlightTags);
  const muteSettings = useSelector((state) => state.muteSettings);
  const muteTags = useSelector((state) => state.muteTags);
  const muteUsers = useSelector((state) => state.muteUsers);
  const novelSettings = useSelector((state) => state.novelSettings);
  const novelRankingSettings = useSelector(
    (state) => state.novelRankingSettings,
  );
  const themeSettings = useSelector((state) => state.theme);
  const searchHistory = useSelector((state) => state.searchHistory);

  const theme = useTheme();
  const { i18n } = useLocalization();

  const showToast = (message) => {
    DeviceEventEmitter.emit('showToast', message);
  };

  const applyBackupContent = (rawContent) => {
    const parsed = parseAndValidateBackup(rawContent);
    if (!parsed.valid) {
      showToast(i18n.backupInvalidFile);
      return false;
    }
    const { data } = parsed;
    Object.keys(RESTORE_ACTION_MAP).forEach((key) => {
      if (Object.prototype.hasOwnProperty.call(data, key)) {
        dispatch(RESTORE_ACTION_MAP[key](data[key]));
      }
    });
    showToast(i18n.backupRestoreSuccessfully);
    return true;
  };

  const handleOnPressRestoreFromFile = async () => {
    try {
      const picker = NativeModules?.PXFilePicker;
      if (!picker || typeof picker.pickJsonFile !== 'function') {
        showToast(i18n.backupFileNotFound);
        return null;
      }
      const picked = await picker.pickJsonFile();
      if (!picked) {
        return null;
      }
      applyBackupContent(typeof picked.content === 'string' ? picked.content : '');
      return null;
    } catch (_err) {
      showToast(i18n.backupInvalidFile);
      return null;
    }
  };

  const handleOnPressConfirmBackup = async () => {
    try {
      const picker = NativeModules?.PXFilePicker;
      if (!picker || typeof picker.saveTextFile !== 'function') {
        showToast(i18n.backupError);
        return null;
      }
      const backupSettings = JSON.stringify({
        appVersion: DeviceInfo.getVersion(),
        createdAt: moment().toDate(),
        data: {
          readingSettings,
          saveImageSettings,
          initialScreenSettings,
          likeButtonSettings,
          trendingSearchSettings,
          highlightTags,
          muteSettings,
          muteTags,
          muteUsers,
          novelSettings,
          novelRankingSettings,
          theme: themeSettings,
          searchHistory,
        },
      });
      if (utf8ByteLength(backupSettings) > MAX_BACKUP_BYTES) {
        showToast('备份文件超过 20 MiB，无法保存。');
        return null;
      }
      const saved = await picker.saveTextFile(
        'backup.json',
        backupSettings,
        'application/json',
      );
      if (!saved || !saved.uri) {
        return null;
      }
      showToast(i18n.formatString(i18n.backupSuccessfully, saved.uri));
      return null;
    } catch (err) {
      showToast(
        err?.code === 'E_FILE_TOO_LARGE'
          ? '备份文件超过 20 MiB，无法保存。'
          : i18n.backupError,
      );
      return null;
    }
  };

  const handleOnPressConfirmRestore = async () =>
    handleOnPressRestoreFromFile();

  const handleOnPressBackup = () => {
    Alert.alert(
      i18n.backupConfirm,
      null,
      [
        { text: i18n.cancel, style: 'cancel' },
        { text: i18n.ok, onPress: handleOnPressConfirmBackup },
      ],
      { cancelable: false },
    );
  };

  const handleOnPressRestore = () => {
    Alert.alert(
      i18n.backupRestoreConfirm,
      null,
      [
        { text: i18n.cancel, style: 'cancel' },
        { text: i18n.ok, onPress: handleOnPressConfirmRestore },
      ],
      { cancelable: false },
    );
  };

  return (
    <TopInsetList>
      <ScrollView
        automaticallyAdjustKeyboardInsets
        style={[
          globalStyles.container,
          { backgroundColor: theme.colors.background },
        ]}
      >
        <PXListItem
          title={i18n.backupData}
          description={i18n.backupDataDescription}
          onPress={handleOnPressBackup}
        />
        <PXListItem
          title={i18n.backupRestoreData}
          onPress={handleOnPressRestore}
        />
        <PXListItem
          title={i18n.backupRestoreFromFile}
          description={i18n.backupRestoreFromFileDescription}
          onPress={handleOnPressRestoreFromFile}
        />
        <EventSettings />
        <BottomInset />
      </ScrollView>
    </TopInsetList>
  );
};

export default Backup;
