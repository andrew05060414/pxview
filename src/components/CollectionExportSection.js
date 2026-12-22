import React from 'react';
import {
  View,
  DeviceEventEmitter,
  Platform,
  NativeModules,
} from 'react-native';
import { useSelector } from 'react-redux';
import { Button } from 'react-native-paper';
import RNFetchBlob from 'react-native-blob-util';
import Share from 'react-native-share';
import { connectLocalization } from './Localization';
import {
  toCsv,
  toJson,
  buildExportFileName,
} from '../common/helpers/bookmarkExport';
import { globalStyleVariables } from '../styles';

const { dirs, isDir, mkdir, writeFile, unlink } = RNFetchBlob.fs;

const styles = {
  container: {
    padding: 10,
  },
  button: {
    marginTop: 10,
  },
};

const CollectionExportSection = ({ i18n }) => {
  const items = useSelector((state) => state.bookmarkLibrary.items);
  const isEmpty = !items || !Object.keys(items).length;

  const shareExportedCopy = async (fileName, data, mimeType) => {
    const cacheBaseDir =
      Platform.OS === 'android' ? dirs.CacheDir : dirs.DocumentDir;
    if (!cacheBaseDir) {
      return;
    }
    const shareDir = `${cacheBaseDir}/pxviewr_export`;
    if (!(await isDir(shareDir))) {
      await mkdir(shareDir);
    }
    const sharePath = `${shareDir}/${fileName}`;
    await writeFile(sharePath, data, 'utf8');
    try {
      // react-native-share's Android FileProvider exposes cache-path cleanly.
      await Share.open({
        title: 'PXView',
        url: `file://${sharePath}`,
        filename: fileName,
        type: mimeType,
      });
    } catch (_shareErr) {
      // user dismissed the share sheet
    } finally {
      try {
        await unlink(sharePath);
      } catch (_cleanupErr) {
        // The share copy is best-effort and must not hide a successful export.
      }
    }
  };

  const handleOnPressExport = async (format) => {
    if (isEmpty) {
      return;
    }
    try {
      const picker = NativeModules?.PXFilePicker;
      if (!picker || typeof picker.saveTextFile !== 'function') {
        DeviceEventEmitter.emit('showToast', i18n.collectionExportError);
        return;
      }
      const fileName = buildExportFileName(format);
      const data = format === 'csv' ? toCsv(items) : toJson(items);
      const mimeType = format === 'csv' ? 'text/csv' : 'application/json';
      const saved = await picker.saveTextFile(fileName, data, mimeType);
      if (!saved || !saved.uri) {
        return;
      }
      DeviceEventEmitter.emit(
        'showToast',
        i18n.formatString(i18n.collectionExportSuccess, saved.uri),
      );
      try {
        await shareExportedCopy(fileName, data, mimeType);
      } catch (_shareErr) {
        // The document was already saved to the user-selected destination.
      }
    } catch (_err) {
      DeviceEventEmitter.emit('showToast', i18n.collectionExportError);
    }
  };

  return (
    <View style={styles.container}>
      <Button
        mode="outlined"
        disabled={isEmpty}
        textColor={globalStyleVariables.PRIMARY_COLOR}
        style={styles.button}
        onPress={() => handleOnPressExport('csv')}
      >
        {i18n.collectionExportCsv}
      </Button>
      <Button
        mode="outlined"
        disabled={isEmpty}
        textColor={globalStyleVariables.PRIMARY_COLOR}
        style={styles.button}
        onPress={() => handleOnPressExport('json')}
      >
        {i18n.collectionExportJson}
      </Button>
      {isEmpty && (
        <Button
          disabled
          mode="text"
          style={styles.button}
        >
          {i18n.collectionExportEmpty}
        </Button>
      )}
    </View>
  );
};

export default connectLocalization(CollectionExportSection);
