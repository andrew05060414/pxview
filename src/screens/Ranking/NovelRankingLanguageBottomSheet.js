import React from 'react';
import PXBottomSheet from '../../components/PXBottomSheet';
import PXBottomSheetButton from '../../components/PXBottomSheetButton';
import PXBottomSheetCancelButton from '../../components/PXBottomSheetCancelButton';
import { NOVEL_RANKING_LANGUAGES } from '../../common/constants';

const NovelRankingLanguageBottomSheet = ({
  visible,
  value,
  i18n,
  onChange,
  onReset,
  onCancel,
}) => {
  const isSimplifiedChinese =
    value === NOVEL_RANKING_LANGUAGES.SIMPLIFIED_CHINESE;
  return (
    <PXBottomSheet visible={visible} onCancel={onCancel}>
      <PXBottomSheetButton
        iconName={isSimplifiedChinese ? 'check-circle' : 'circle-o'}
        iconType="font-awesome"
        text={i18n.rankingLanguageSimplifiedChinese}
        onPress={() => onChange(NOVEL_RANKING_LANGUAGES.SIMPLIFIED_CHINESE)}
        accessibilityRole="button"
        accessibilityLabel={i18n.rankingLanguageSimplifiedChinese}
      />
      <PXBottomSheetButton
        iconName={!isSimplifiedChinese ? 'check-circle' : 'circle-o'}
        iconType="font-awesome"
        text={i18n.rankingLanguageAll}
        onPress={() => onChange(NOVEL_RANKING_LANGUAGES.ALL)}
        accessibilityRole="button"
        accessibilityLabel={i18n.rankingLanguageAll}
      />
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
};

export default NovelRankingLanguageBottomSheet;
