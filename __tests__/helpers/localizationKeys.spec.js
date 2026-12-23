const fs = require('fs');
const path = require('path');

const SRC_DIR = path.join(__dirname, '../../src');
// Provided by react-native-localization, not by the catalogs.
const I18N_METHODS = ['formatString', 'getLanguage', 'setLanguage'];

const listSourceFiles = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return listSourceFiles(file);
    }
    return entry.name.endsWith('.js') ? [file] : [];
  });

const locales = {
  en: require('../../src/common/constants/strings/en.json'),
  ja: require('../../src/common/constants/strings/ja.json'),
  zh: require('../../src/common/constants/strings/zh.json'),
  'zh-TW': require('../../src/common/constants/strings/zh-TW.json'),
  'zh-HK': require('../../src/common/constants/strings/zh-HK.json'),
  'zh-MO': require('../../src/common/constants/strings/zh-MO.json'),
};

describe('localization catalogs', () => {
  it('keep the same keys in every supported locale', () => {
    const [baseLocale, ...otherLocales] = Object.entries(locales);
    const baseKeys = Object.keys(baseLocale[1]).sort();

    otherLocales.forEach(([, strings]) => {
      expect(Object.keys(strings).sort()).toEqual(baseKeys);
    });
  });

  it('have a text for every label used in the source', () => {
    const missing = listSourceFiles(SRC_DIR).flatMap((file) =>
      [...fs.readFileSync(file, 'utf8').matchAll(/\bi18n\??\.(\w+)/g)]
        .map(([, key]) => key)
        .filter((key) => !I18N_METHODS.includes(key) && !(key in locales.en))
        .map((key) => `${path.relative(SRC_DIR, file)}: ${key}`),
    );

    expect(missing).toEqual([]);
  });
});
