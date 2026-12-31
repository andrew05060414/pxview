import React from 'react';
import renderer, { act } from 'react-test-renderer';
import {
  Alert,
  DeviceEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Platform,
} from 'react-native';

jest.mock('moment', () => {
  const actual = jest.requireActual('moment');
  const mocked = jest.fn(() => actual('2026-01-01T00:00:00.000Z'));
  Object.assign(mocked, actual);
  return mocked;
});

const mockDispatch = jest.fn();

const mockState = {
  readingSettings: { mode: 'scroll' },
  saveImageSettings: { fileName: 'WORK_ID' },
  initialScreenSettings: { routeName: 'Recommended' },
  likeButtonSettings: { actionType: 'public' },
  trendingSearchSettings: { isShowTrendingSearch: true },
  highlightTags: { items: ['miku'] },
  muteSettings: { isHideMuteOnSearchResult: true },
  muteTags: { items: ['spam'] },
  muteUsers: { items: [{ id: '7', name: 'muted' }] },
  novelSettings: { fontSize: 16 },
  novelRankingSettings: { language: 'zh-CN' },
  theme: { name: 'dark' },
  searchHistory: { items: ['miku'] },
};

jest.mock('react-redux', () => ({
  useDispatch: () => mockDispatch,
  useSelector: (selector) => selector(mockState),
}));

jest.mock('react-native-paper', () => ({
  useTheme: () => ({ colors: { background: '#000' } }),
  Divider: 'Divider',
  Button: 'Button',
}));

jest.mock('react-native-device-info', () => ({
  getVersion: () => '6.0.3',
}));

jest.mock('../../src/components/Localization', () => ({
  useLocalization: () => ({
    i18n: {
      formatString: (s, ...args) => `${s}:${args.join(',')}`,
      backupData: 'backupData',
      backupDataDescription: 'backupDataDescription',
      backupRestoreData: 'backupRestoreData',
      backupRestoreFromFile: 'backupRestoreFromFile',
      backupRestoreFromFileDescription: 'backupRestoreFromFileDescription',
      backupConfirm: 'backupConfirm',
      backupRestoreConfirm: 'backupRestoreConfirm',
      backupSuccessfully: 'backupSuccessfully',
      backupRestoreSuccessfully: 'backupRestoreSuccessfully',
      backupFileNotFound: 'backupFileNotFound',
      backupChooseFile: 'backupChooseFile',
      backupError: 'backupError',
      backupInvalidFile: 'backupInvalidFile',
      cancel: 'cancel',
      ok: 'ok',
    },
  }),
}));

jest.mock('../../src/components/PXListItem', () => {
  const ReactLib = require('react');
  return (props) => ReactLib.createElement('PXListItem', props);
});

const {
  default: Backup,
  MAX_BACKUP_BYTES,
  utf8ByteLength,
} = require('../../src/screens/MyPage/Backup');

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

describe('Backup screen (SAF document picker without SDCardDir or legacy storage permissions)', () => {
  const originalOS = Platform.OS;
  const originalVersion = Platform.Version;

  const renderBackup = () => {
    let tree;
    act(() => {
      tree = renderer.create(<Backup />);
    });
    return tree.root.findAllByType('PXListItem');
  };

  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    Object.defineProperty(Platform, 'Version', { value: 36, configurable: true });
    delete NativeModules.PXFilePicker;
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
    Object.defineProperty(Platform, 'Version', { value: originalVersion, configurable: true });
    jest.restoreAllMocks();
  });

  it('saves backup JSON via system save picker without requesting WRITE_EXTERNAL_STORAGE', async () => {
    const permSpy = jest.spyOn(PermissionsAndroid, 'request');
    const emitSpy = jest.spyOn(DeviceEventEmitter, 'emit');
    const mockSave = jest.fn(() =>
      Promise.resolve({
        uri: 'content://com.android.externalstorage.documents/document/backup.json',
        fileName: 'backup.json',
      }),
    );
    NativeModules.PXFilePicker = { saveTextFile: mockSave };
    jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
      buttons.find((b) => b.text === 'ok')?.onPress?.();
    });

    const items = renderBackup();
    await act(async () => {
      items[0].props.onPress();
      await flushMicrotasks();
    });

    expect(permSpy).not.toHaveBeenCalled();
    expect(mockSave).toHaveBeenCalledWith(
      'backup.json',
      expect.any(String),
      'application/json',
    );
    const savedPayload = JSON.parse(mockSave.mock.calls[0][1]);
    expect(savedPayload).toMatchObject({
      appVersion: '6.0.3',
      data: mockState,
    });
    expect(savedPayload.createdAt).toBeDefined();
    expect(emitSpy).toHaveBeenCalledWith(
      'showToast',
      'backupSuccessfully:content://com.android.externalstorage.documents/document/backup.json',
    );
  });

  it('returns silently when user cancels save or restore picker', async () => {
    const emitSpy = jest.spyOn(DeviceEventEmitter, 'emit');
    const mockSave = jest.fn(() => Promise.resolve(null));
    const mockPick = jest.fn(() => Promise.resolve(null));
    NativeModules.PXFilePicker = {
      saveTextFile: mockSave,
      pickJsonFile: mockPick,
    };
    jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
      buttons.find((b) => b.text === 'ok')?.onPress?.();
    });

    const items = renderBackup();
    await act(async () => {
      items[0].props.onPress();
      await flushMicrotasks();
    });
    await act(async () => {
      items[1].props.onPress();
      await flushMicrotasks();
    });

    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(mockPick).toHaveBeenCalledTimes(1);
    expect(emitSpy).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('restores all 13 slices from a legacy backup picked via system picker', async () => {
    const emitSpy = jest.spyOn(DeviceEventEmitter, 'emit');
    const legacyBackup = JSON.stringify({
      appVersion: '5.3.5',
      createdAt: '2026-09-01T00:00:00.000Z',
      data: mockState,
    });
    NativeModules.PXFilePicker = {
      pickJsonFile: jest.fn(() =>
        Promise.resolve({
          uri: 'content://doc/backup.json',
          content: legacyBackup,
        }),
      ),
    };
    jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
      buttons.find((b) => b.text === 'ok')?.onPress?.();
    });

    const items = renderBackup();
    await act(async () => {
      items[1].props.onPress();
      await flushMicrotasks();
    });

    expect(mockDispatch).toHaveBeenCalledTimes(13);
    expect(emitSpy).toHaveBeenCalledWith(
      'showToast',
      'backupRestoreSuccessfully',
    );
  });

  it('restores only present keys for a partial backup', async () => {
    const emitSpy = jest.spyOn(DeviceEventEmitter, 'emit');
    NativeModules.PXFilePicker = {
      pickJsonFile: jest.fn(() =>
        Promise.resolve({
          uri: 'content://doc/partial.json',
          content: JSON.stringify({
            appVersion: '5.3.5',
            data: { theme: { name: 'light' } },
          }),
        }),
      ),
    };

    const items = renderBackup();
    await act(async () => {
      items[2].props.onPress();
      await flushMicrotasks();
    });

    expect(mockDispatch).toHaveBeenCalledTimes(1);
    expect(mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: { state: { name: 'light' } },
      }),
    );
    expect(emitSpy).toHaveBeenCalledWith(
      'showToast',
      'backupRestoreSuccessfully',
    );
  });

  it('shows backupError when save fails and backupInvalidFile without dispatching on bad JSON or malformed slices', async () => {
    const emitSpy = jest.spyOn(DeviceEventEmitter, 'emit');
    const mockSave = jest.fn(() => Promise.reject(new Error('EIO')));
    NativeModules.PXFilePicker = { saveTextFile: mockSave };
    jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
      buttons.find((b) => b.text === 'ok')?.onPress?.();
    });

    const items = renderBackup();
    await act(async () => {
      items[0].props.onPress();
      await flushMicrotasks();
    });
    expect(emitSpy).toHaveBeenCalledWith('showToast', 'backupError');

    for (const content of [
      '{not-json',
      '',
      JSON.stringify({ appVersion: '6.0.0', data: { searchHistory: { items: [{ bad: true }] } } }),
      JSON.stringify({ appVersion: '6.0.0', data: { muteUsers: [null] } }),
    ]) {
      jest.clearAllMocks();
      NativeModules.PXFilePicker = {
        pickJsonFile: jest.fn(() =>
          Promise.resolve({ uri: 'content://bad', content }),
        ),
      };
      // eslint-disable-next-line no-await-in-loop
      await act(async () => {
        items[2].props.onPress();
        await flushMicrotasks();
      });
      expect(emitSpy).toHaveBeenCalledWith('showToast', 'backupInvalidFile');
      expect(mockDispatch).not.toHaveBeenCalled();
    }
  });

it('enforces backup size on the real save flow with UTF-8 boundaries', async () => {
  const originalSearchHistory = mockState.searchHistory;
  const emitSpy = jest.spyOn(DeviceEventEmitter, 'emit');
  const mockSave = jest.fn(() => Promise.resolve({ uri: 'content://backup' }));
  NativeModules.PXFilePicker = { saveTextFile: mockSave };
  jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
    buttons.find((b) => b.text === 'ok')?.onPress?.();
  });

  try {
    mockState.searchHistory = { items: [''] };
    const initialItems = renderBackup();
    await act(async () => {
      initialItems[0].props.onPress();
      await flushMicrotasks();
    });
    const basePayload = mockSave.mock.calls[0][1];
    const token = '"searchHistory":{"items":[""]}';
    expect(basePayload).toContain(token);
    const baseBytes = utf8ByteLength(basePayload);

    const runAt = async (targetBytes) => {
      const delta = targetBytes - baseBytes;
      const value =
        '界'.repeat(Math.floor(delta / 3)) + 'a'.repeat(delta % 3);
      mockState.searchHistory = { items: [value] };
      mockSave.mockClear();
      const items = renderBackup();
      await act(async () => {
        items[0].props.onPress();
        await flushMicrotasks();
      });
      return { payload: mockSave.mock.calls[0]?.[1], value };
    };

    const before = await runAt(MAX_BACKUP_BYTES - 1);
    expect(before.payload).toBeDefined();
    expect(utf8ByteLength(before.payload)).toBe(MAX_BACKUP_BYTES - 1);

    const exact = await runAt(MAX_BACKUP_BYTES);
    expect(exact.payload).toBeDefined();
    expect(utf8ByteLength(exact.payload)).toBe(MAX_BACKUP_BYTES);

    const over = await runAt(MAX_BACKUP_BYTES + 1);
    expect(over.payload).toBeUndefined();
    expect(emitSpy).toHaveBeenCalledWith(
      'showToast',
      '备份文件超过 20 MiB，无法保存。',
    );
  } finally {
    mockState.searchHistory = originalSearchHistory;
  }
});

it('shows the explicit size error when the native save rejects', async () => {
  const emitSpy = jest.spyOn(DeviceEventEmitter, 'emit');
  NativeModules.PXFilePicker = {
    saveTextFile: jest.fn(() => Promise.reject({ code: 'E_FILE_TOO_LARGE' })),
  };
  jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
    buttons.find((b) => b.text === 'ok')?.onPress?.();
  });

  const items = renderBackup();
  await act(async () => {
    items[0].props.onPress();
    await flushMicrotasks();
  });

  expect(emitSpy).toHaveBeenCalledWith(
    'showToast',
    '备份文件超过 20 MiB，无法保存。',
  );
});

it('checks the 20 MiB UTF-8 boundary with multibyte content', () => {
  const before = `a`.repeat(MAX_BACKUP_BYTES - 4) + '界';
  const exact = `a`.repeat(MAX_BACKUP_BYTES - 3) + '界';
  const over = `a`.repeat(MAX_BACKUP_BYTES - 2) + '界';

  expect(utf8ByteLength(before)).toBe(MAX_BACKUP_BYTES - 1);
  expect(utf8ByteLength(exact)).toBe(MAX_BACKUP_BYTES);
  expect(utf8ByteLength(over)).toBe(MAX_BACKUP_BYTES + 1);
});
});

it('enables PXRead from Backup and retries a pending event manually', async () => {
  const { reporter } = require('../../src/common/helpers/pxviewEvents');
  const { TextInput, NativeModules } = require('react-native');
  const events = { addEventListener: () => {} };
  reporter.start(
    { getItem: async () => null, setItem: async () => {} },
    {},
    events,
    events,
  );
  const post = jest.fn().mockResolvedValueOnce(500).mockResolvedValue(200);
  NativeModules.PXEventTransport = { post };
  let tree;
  try {
    await act(async () => { tree = renderer.create(<Backup />); });
    const toggle = tree.root.findByProps({ accessibilityLabel: '自动上报到 PXRead' });
    expect(toggle.props.value).toBe(false);
    act(() => {
      tree.root.findAllByType(TextInput)[0].props.onChangeText('https://reader.local');
    });
    await act(async () => { await toggle.props.onValueChange(true); });
    expect(toggle.props.value).toBe(true);
    await act(async () => {
      reporter.enqueue({ type: 'follow_author', author_id: 7, item_id: 7, source: 'pxview', ts: new Date().toISOString() });
    });
    const retry = tree.root.findAllByType('Button').find(button => button.props.children === '立即重试');
    expect(retry.props.disabled).toBe(false);
    await act(async () => { retry.props.onPress(); });
    expect(retry.props.disabled).toBe(true);
    expect(post).toHaveBeenCalledWith('https://reader.local/api/events/pxview', '', expect.any(String));
  } finally {
    delete NativeModules.PXEventTransport;
    act(() => tree?.unmount());
  }
});
