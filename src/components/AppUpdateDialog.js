import React, { useContext, useEffect, useSyncExternalStore } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Dialog, Portal, ProgressBar, Text, useTheme } from 'react-native-paper';
import GlassDialog from './GlassDialog';
import { LocalizationContext } from './Localization/LocalizationProvider';
import { appUpdater, formatBytes } from '../common/helpers/appUpdater';

const styles = StyleSheet.create({
  meta: {
    fontSize: 13,
    opacity: 0.72,
    marginBottom: 10,
  },
  notesScroll: {
    maxHeight: 200,
    marginBottom: 8,
  },
  notesText: {
    fontSize: 13,
    lineHeight: 20,
  },
  progressContainer: {
    marginTop: 12,
  },
  progressBar: {
    height: 6,
    borderRadius: 3,
  },
  progressText: {
    fontSize: 12,
    opacity: 0.75,
    marginTop: 6,
  },
  statusText: {
    fontSize: 13,
    lineHeight: 20,
    marginTop: 8,
  },
  actions: {
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
  },
});

const DEFAULT_LABELS = {
  updateAvailableTitle: 'New version {0}',
  updateCurrentVersion: 'Current: v{0}',
  updateDownloadNow: 'Update now',
  updateLater: 'Later',
  updateSkipVersion: 'Skip version',
  updateDownloading: 'Downloading update...',
  updateVerifying: 'Verifying APK integrity and signature...',
  updatePermissionNeeded:
    'Allow PxView to install unknown apps to finish updating.',
  updateOpenPermissionSettings: 'Allow install',
  updateOpenBrowser: 'Open in browser',
  updateDownloadFailed: 'Update failed',
  updateFailedSignature: 'Signature check failed. Install aborted.',
  updateFailedSha256: 'File checksum mismatch. Please retry.',
  updateFailedPackage: 'APK package name does not match this app.',
  updateFailedDowngrade: 'Downloaded APK is older than installed version.',
  cancel: 'Cancel',
  close: 'Close',
  retry: 'Retry',
};

const formatLabel = (template, ...values) =>
  String(template || '').replace(/\{(\d+)\}/g, (_, index) =>
    values[index] !== undefined ? String(values[index]) : '',
  );

const getFailureLabel = (labels, errorCode, errorMessage) => {
  switch (errorCode) {
    case 'E_SIGNATURE_MISMATCH':
      return labels.updateFailedSignature;
    case 'E_SHA256_MISMATCH':
      return labels.updateFailedSha256;
    case 'E_PACKAGE_MISMATCH':
      return labels.updateFailedPackage;
    case 'E_DOWNGRADE':
      return labels.updateFailedDowngrade;
    default:
      return errorMessage
        ? `${labels.updateDownloadFailed}: ${errorMessage}`
        : labels.updateDownloadFailed;
  }
};

const AppUpdateDialog = () => {
  const theme = useTheme();
  const localization = useContext(LocalizationContext);
  const state = useSyncExternalStore(appUpdater.subscribe, appUpdater.snapshot);

  useEffect(() => {
    if (Platform.OS !== 'android') {
      return undefined;
    }
    appUpdater.scheduleStartupCheck();
    return () => {
      appUpdater.disposeStartupTimer();
    };
  }, []);

  const visiblePhases = [
    'available',
    'downloading',
    'verifying',
    'permissionNeeded',
    'downloadFailed',
  ];
  if (Platform.OS !== 'android' || !visiblePhases.includes(state.phase) || !state.release) {
    return null;
  }

  const i18n = (localization && localization.i18n) || {};
  const label = (key) => i18n[key] || DEFAULT_LABELS[key] || '';
  const textColor = theme.colors.onSurface || theme.colors.text;
  const sizeLabel =
    state.release.asset && state.release.asset.sizeBytes > 0
      ? ` · ${formatBytes(state.release.asset.sizeBytes)}`
      : '';
  const metaText = `${formatLabel(
    label('updateCurrentVersion'),
    state.currentVersion || '?',
  )}${sizeLabel}`;

  const renderBody = () => {
    if (state.phase === 'downloading') {
      const progressText =
        state.bytesTotal > 0
          ? `${Math.round(state.progress * 100)}% (${formatBytes(
              state.bytesWritten,
            )} / ${formatBytes(state.bytesTotal)})`
          : formatBytes(state.bytesWritten);
      return (
        <View style={styles.progressContainer}>
          <Text style={[styles.statusText, { color: textColor }]}>
            {label('updateDownloading')}
          </Text>
          <ProgressBar
            progress={state.bytesTotal > 0 ? state.progress : undefined}
            indeterminate={state.bytesTotal <= 0}
            style={styles.progressBar}
          />
          <Text style={[styles.progressText, { color: textColor }]}>
            {progressText}
          </Text>
        </View>
      );
    }

    if (state.phase === 'verifying') {
      return (
        <View style={styles.progressContainer}>
          <Text style={[styles.statusText, { color: textColor }]}>
            {label('updateVerifying')}
          </Text>
          <ProgressBar indeterminate style={styles.progressBar} />
        </View>
      );
    }

    if (state.phase === 'permissionNeeded') {
      return (
        <Text style={[styles.statusText, { color: textColor }]}>
          {label('updatePermissionNeeded')}
        </Text>
      );
    }

    if (state.phase === 'downloadFailed') {
      return (
        <Text style={[styles.statusText, { color: theme.colors.error || textColor }]}>
          {getFailureLabel(
            {
              updateDownloadFailed: label('updateDownloadFailed'),
              updateFailedSignature: label('updateFailedSignature'),
              updateFailedSha256: label('updateFailedSha256'),
              updateFailedPackage: label('updateFailedPackage'),
              updateFailedDowngrade: label('updateFailedDowngrade'),
            },
            state.errorCode,
            state.errorMessage,
          )}
        </Text>
      );
    }

    return state.release.notes ? (
      <ScrollView style={styles.notesScroll}>
        <Text style={[styles.notesText, { color: textColor }]}>
          {state.release.notes}
        </Text>
      </ScrollView>
    ) : null;
  };

  const renderActions = () => {
    switch (state.phase) {
      case 'downloading':
        return (
          <Button onPress={() => appUpdater.cancelDownload()}>
            {label('cancel')}
          </Button>
        );
      case 'verifying':
        return (
          <Button disabled>
            {label('updateVerifying')}
          </Button>
        );
      case 'permissionNeeded':
        return (
          <>
            <Button onPress={() => appUpdater.closeDialog()}>
              {label('cancel')}
            </Button>
            <Button onPress={() => appUpdater.openInstallPermissionAndWait()}>
              {label('updateOpenPermissionSettings')}
            </Button>
          </>
        );
      case 'downloadFailed':
        return (
          <>
            <Button onPress={() => appUpdater.closeDialog()}>
              {label('close')}
            </Button>
            <Button onPress={() => appUpdater.openReleasePage()}>
              {label('updateOpenBrowser')}
            </Button>
            <Button onPress={() => appUpdater.retryDownload()}>
              {label('retry')}
            </Button>
          </>
        );
      default:
        return (
          <>
            <Button onPress={() => appUpdater.dismissCurrentVersion()}>
              {label('updateSkipVersion')}
            </Button>
            <Button onPress={() => appUpdater.closeDialog()}>
              {label('updateLater')}
            </Button>
            <Button onPress={() => appUpdater.startDownload()}>
              {label('updateDownloadNow')}
            </Button>
          </>
        );
    }
  };

  const dismissible = state.phase === 'available' || state.phase === 'downloadFailed';

  return (
    <Portal>
      <GlassDialog
        visible
        dismissable={dismissible}
        onDismiss={dismissible ? () => appUpdater.closeDialog() : undefined}
      >
        <Dialog.Title>
          {formatLabel(
            label('updateAvailableTitle'),
            state.release.tagName || `v${state.release.version}`,
          )}
        </Dialog.Title>
        <Dialog.Content>
          <Text style={[styles.meta, { color: textColor }]}>{metaText}</Text>
          {renderBody()}
        </Dialog.Content>
        <Dialog.Actions style={styles.actions}>{renderActions()}</Dialog.Actions>
      </GlassDialog>
    </Portal>
  );
};

export default AppUpdateDialog;
