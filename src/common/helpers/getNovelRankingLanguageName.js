import {
  NOVEL_RANKING_LANGUAGES,
  NOVEL_RANKING_LANGUAGE_NAMES,
} from '../constants';

const getNovelRankingLanguageName = (language, i18n) => {
  switch (language) {
    case NOVEL_RANKING_LANGUAGES.ALL:
      return i18n.rankingLanguageAll;
    case NOVEL_RANKING_LANGUAGES.SIMPLIFIED_CHINESE:
      return i18n.rankingLanguageSimplifiedChinese;
    case NOVEL_RANKING_LANGUAGES.OTHER:
      return i18n.rankingLanguageOther;
    default:
      return NOVEL_RANKING_LANGUAGE_NAMES[language];
  }
};

export default getNovelRankingLanguageName;
