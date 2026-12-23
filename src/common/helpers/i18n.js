import LocalizedStrings from 'react-native-localization';
import strings from '../constants/strings';

const localizedStrings = new LocalizedStrings(strings);

// iOS says zh-Hant, zh-Hant-TW or zh-Hant-HK for Traditional Chinese. The
// library does not know these and would fall back to zh, which is Simplified.
const traditionalChinese = /^zh-Hant(?:-(HK|MO))?/.exec(
  localizedStrings.getInterfaceLanguage(),
);
if (traditionalChinese) {
  localizedStrings.setLanguage(`zh-${traditionalChinese[1] || 'TW'}`);
}

export default localizedStrings;
