import React from 'react';
import { ScrollView } from 'react-native';
import PXBottomSheet from '../../components/PXBottomSheet';
import PXBottomSheetButton from '../../components/PXBottomSheetButton';
import PXBottomSheetCancelButton from '../../components/PXBottomSheetCancelButton';
import getNovelRankingLanguageName from '../../common/helpers/getNovelRankingLanguageName';
import {
  NOVEL_RANKING_LANGUAGES,
  NOVEL_RANKING_LANGUAGE_NAMES,
} from '../../common/constants';

const LANGUAGES = [
  NOVEL_RANKING_LANGUAGES.SIMPLIFIED_CHINESE,
  NOVEL_RANKING_LANGUAGES.ALL,
  ...Object.keys(NOVEL_RANKING_LANGUAGE_NAMES),
  NOVEL_RANKING_LANGUAGES.OTHER,
];

const NovelRankingLanguageBottomSheet = ({
  visible,
  value,
  i18n,
  onChange,
  onReset,
  onCancel,
}) => (
  <PXBottomSheet visible={visible} onCancel={onCancel}>
    <ScrollView>
      {LANGUAGES.map((language) => {
        const name = getNovelRankingLanguageName(language, i18n);
        return (
          <PXBottomSheetButton
            key={language}
            iconName={language === value ? 'check-circle' : 'circle-o'}
            iconType="font-awesome"
            text={name}
            onPress={() => onChange(language)}
            accessibilityRole="button"
            accessibilityLabel={name}
          />
        );
      })}
    </ScrollView>
    <PXBottomSheetButton
      iconName="refresh"
      iconType="font-awesome"
      text={i18n.rankingLanguageReset}
      onPress={onReset}
      accessibilityRole="button"
      accessibilityLabel={i18n.rankingLanguageReset}
    />
    <PXBottomSheetCancelButton onPress={onCancel} text={i18n.cancel} />
  </PXBottomSheet>
);

export default NovelRankingLanguageBottomSheet;
