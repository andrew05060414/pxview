import React from 'react';
import renderer, { act } from 'react-test-renderer';
import {
  DeviceEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Platform,
} from 'react-native';

const mockIsDir = jest.fn(() => Promise.resolve(true));
const mockMkdir = jest.fn(() => Promise.resolve());
const mockWriteFile = jest.fn(() => Promise.resolve());
const mockUnlink = jest.fn(() => Promise.resolve());
const mockShareOpen = jest.fn(() => Promise.resolve({ success: true }));

const defaultMockItems = {
  'illust:101': {
    id: '101',
    type: 'illust',
    restrict: 'public',
    title: 'Sunset',
    tags: ['landscape'],
    userId: '7',
    userName: 'ArtistA',
    seriesTitle: null,
    createDate: '2025-05-01T00:00:00+09:00',
    totalBookmarks: 500,
    totalView: 2000,
    textLength: null,
    pageCount: 1,
    xRestrict: 0,
  },
};

let mockCurrentItems = defaultMockItems;

jest.mock('react-redux', () => ({
  useSelector: (selector) =>
    selector({ bookmarkLibrary: { items: mockCurrentItems } }),
}));

jest.mock('react-native-paper', () => {
  const ReactLib = require('react');
  return {
    useTheme: () => ({ colors: { disabled: '#888' } }),
    Button: (props) => ReactLib.createElement('PaperButton', props, props.children),
  };
});

jest.mock('react-native-blob-util', () => ({
  __esModule: true,
  default: {
    fs: {
      dirs: {
        CacheDir: '/data/user/0/com.utopia.pxviewr/cache',
        DocumentDir: '/var/mobile/Documents',
      },
      isDir: (...args) => mockIsDir(...args),
      mkdir: (...args) => mockMkdir(...args),
      writeFile: (...args) => mockWriteFile(...args),
      unlink: (...args) => mockUnlink(...args),
    },
  },
}));

jest.mock('react-native-share', () => ({
  __esModule: true,
  default: {
    open: (...args) => mockShareOpen(...args),
  },
}));

jest.mock('../../src/components/Localization', () => {
  const ReactLib = require('react');
  return {
    connectLocalization: (Comp) => (props) =>
      ReactLib.createElement(Comp, {
        ...props,
        i18n: {
          formatString: (s, ...args) => `${s}:${args.join(',')}`,
          collectionExportCsv: 'Export CSV',
          collectionExportJson: 'Export JSON',
          collectionExportEmpty: 'Empty',
          collectionExportSuccess: 'Exported',
          collectionExportError: 'Export failed',
        },
      }),
  };
});

const CollectionExportSection = require('../../src/components/CollectionExportSection')
  .default;

describe('CollectionExportSection (SAF save picker & share)', () => {
  const originalOS = Platform.OS;
  const originalVersion = Platform.Version;

  const renderButtons = () => {
    let tree;
    act(() => {
      tree = renderer.create(<CollectionExportSection />);
    });
    return tree.root.findAllByType('PaperButton');
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockCurrentItems = defaultMockItems;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    Object.defineProperty(Platform, 'Version', { value: 36, configurable: true });
    delete NativeModules.PXFilePicker;
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
    Object.defineProperty(Platform, 'Version', { value: originalVersion, configurable: true });
    jest.restoreAllMocks();
  });

  it('exports CSV and JSON via system save picker without requesting WRITE_EXTERNAL_STORAGE and shares from CacheDir', async () => {
    const permSpy = jest.spyOn(PermissionsAndroid, 'request');
    const emitSpy = jest.spyOn(DeviceEventEmitter, 'emit');
    const mockSave = jest.fn((fileName) =>
      Promise.resolve({
        uri: `content://doc/${fileName}`,
        fileName,
      }),
    );
    NativeModules.PXFilePicker = { saveTextFile: mockSave };
    const buttons = renderButtons();

    await act(async () => {
      await buttons[0].props.onPress();
    });
    await act(async () => {
      await buttons[1].props.onPress();
    });

    expect(permSpy).not.toHaveBeenCalled();
    expect(mockSave).toHaveBeenNthCalledWith(
      1,
      expect.stringMatching(/^pxview-bookmarks-\d{8}-\d{6}\.csv$/),
      expect.stringContaining('Sunset'),
      'text/csv',
    );
    expect(mockSave).toHaveBeenNthCalledWith(
      2,
      expect.stringMatching(/^pxview-bookmarks-\d{8}-\d{6}\.json$/),
      expect.stringContaining('"title": "Sunset"'),
      'application/json',
    );
    expect(mockWriteFile).toHaveBeenCalledTimes(2);
    expect(mockShareOpen).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        url: expect.stringMatching(/^file:\/\/\/data\/user\/0\/com\.utopia\.pxviewr\/cache\/pxviewr_export\/.*\.csv$/),
        type: 'text/csv',
      }),
    );
    expect(mockShareOpen).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        url: expect.stringMatching(/^file:\/\/\/data\/user\/0\/com\.utopia\.pxviewr\/cache\/pxviewr_export\/.*\.json$/),
        type: 'application/json',
      }),
    );
    expect(mockUnlink).not.toHaveBeenCalled();
    expect(emitSpy).toHaveBeenCalledWith(
      'showToast',
      expect.stringMatching(/^Exported:content:\/\/doc\/.*\.csv$/),
    );
  });

  it('uses iOS CacheDir and removes the share copy after cancellation', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    mockShareOpen.mockRejectedValueOnce(new Error('cancelled'));
    NativeModules.PXFilePicker = {
      saveTextFile: jest.fn(() => Promise.resolve({ uri: 'file:///saved.json' })),
    };

    const buttons = renderButtons();
    await act(async () => {
      await buttons[1].props.onPress();
    });

    expect(mockWriteFile).toHaveBeenCalledWith(
      expect.stringMatching(/^\/data\/user\/0\/com\.utopia\.pxviewr\/cache\/pxviewr_export\/.*\.json$/),
      expect.any(String),
      'utf8',
    );
    expect(mockShareOpen).toHaveBeenCalledTimes(1);
    expect(mockUnlink).toHaveBeenCalledWith(
      expect.stringMatching(/^\/data\/user\/0\/com\.utopia\.pxviewr\/cache\/pxviewr_export\/.*\.json$/),
    );
  });

  it('returns silently without toast, cache write, or share when user cancels save picker', async () => {
    const emitSpy = jest.spyOn(DeviceEventEmitter, 'emit');
    const mockSave = jest.fn(() => Promise.resolve(null));
    NativeModules.PXFilePicker = { saveTextFile: mockSave };

    const buttons = renderButtons();
    await act(async () => {
      await buttons[0].props.onPress();
    });

    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockShareOpen).not.toHaveBeenCalled();
    expect(emitSpy).not.toHaveBeenCalled();
  });

  it('emits visible error toast when save picker fails', async () => {
    const emitSpy = jest.spyOn(DeviceEventEmitter, 'emit');
    NativeModules.PXFilePicker = {
      saveTextFile: jest.fn(() => Promise.reject(new Error('disk full'))),
    };

    const buttons = renderButtons();
    await act(async () => {
      await buttons[0].props.onPress();
    });

    expect(emitSpy).toHaveBeenCalledWith('showToast', 'Export failed');
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockShareOpen).not.toHaveBeenCalled();
  });

  it('keeps export buttons disabled when bookmark library is empty', async () => {
    mockCurrentItems = {};
    const mockSave = jest.fn();
    NativeModules.PXFilePicker = { saveTextFile: mockSave };

    const buttons = renderButtons();
    expect(buttons[0].props.disabled).toBe(true);
    expect(buttons[1].props.disabled).toBe(true);
    await act(async () => {
      await buttons[0].props.onPress();
    });
    expect(mockSave).not.toHaveBeenCalled();
  });
});
