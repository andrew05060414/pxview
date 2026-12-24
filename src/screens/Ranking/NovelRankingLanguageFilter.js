import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import Icon from 'react-native-vector-icons/FontAwesome';
import PXTouchable from '../../components/PXTouchable';
import { NOVEL_RANKING_LANGUAGES } from '../../common/constants';

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    fontWeight: 'bold',
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  buttonText: {
    marginRight: 8,
  },
});

const NovelRankingLanguageFilter = ({ value, i18n, onPress }) => {
  const theme = useTheme();
  const currentLabel =
    value === NOVEL_RANKING_LANGUAGES.SIMPLIFIED_CHINESE
      ? i18n.rankingLanguageSimplifiedChinese
      : i18n.rankingLanguageAll;

  return (
    <View style={styles.container}>
      <View style={styles.controlRow}>
        <Text style={styles.label}>{i18n.rankingLanguageFilter}</Text>
        <PXTouchable
          style={[styles.button, { borderColor: theme.colors.text }]}
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={`${i18n.rankingLanguageFilter}: ${currentLabel}`}
        >
          <Text style={styles.buttonText}>{currentLabel}</Text>
          <Icon name="caret-down" size={18} color={theme.colors.text} />
        </PXTouchable>
      </View>
    </View>
  );
};

export default NovelRankingLanguageFilter;
