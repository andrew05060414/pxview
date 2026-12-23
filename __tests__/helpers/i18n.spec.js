import { NativeModules } from 'react-native';

jest.mock('react-native-localization', () =>
  jest.requireActual('react-native-localization'),
);

const getLanguageOn = (deviceLanguage) => {
  NativeModules.ReactLocalization = { language: deviceLanguage };
  let i18n;
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({ NativeModules }));
    i18n = require('../../src/common/helpers/i18n').default;
  });
  return i18n.getLanguage();
};

describe('language of the device', () => {
  afterEach(() => {
    delete NativeModules.ReactLocalization;
    jest.dontMock('react-native');
  });

  test.each([
    // iOS
    ['zh-Hant-TW', 'zh-TW'],
    ['zh-Hant-HK', 'zh-HK'],
    ['zh-Hant-MO', 'zh-MO'],
    ['zh-Hant', 'zh-TW'],
    ['zh-Hant-US', 'zh-TW'],
    ['zh-Hans-CN', 'zh'],
    ['ja-JP', 'ja'],
    ['fr-FR', 'en'],
    // Android
    ['zh-TW', 'zh-TW'],
    ['zh-HK', 'zh-HK'],
    ['zh-CN', 'zh'],
  ])('%s is shown in %s', (deviceLanguage, language) => {
    expect(getLanguageOn(deviceLanguage)).toBe(language);
  });
});
