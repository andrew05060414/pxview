import React, { useState, useMemo } from 'react';
import { Alert, StyleSheet, View, ScrollView } from 'react-native';
import { useSelector, useDispatch } from 'react-redux';
import {
  useTheme,
  Button,
  ProgressBar,
  Subheading,
  Caption,
  Chip,
  Text,
} from 'react-native-paper';
import { useLocalization } from '../../../components/Localization';
import BottomInset from '../../../components/BottomInset';
import { Card, GlassBackground } from '../../../components/GroupedList';
import SegmentBar from '../../../components/SegmentBar';
import { TopInsetView } from '../../../components/FloatingTop';
import CollectionExportSection from '../../../components/CollectionExportSection';
import CollectionSearchSection from './CollectionSearchSection';
import CollectionGroupingSection from './CollectionGroupingSection';
import CollectionRulesSection from './CollectionRulesSection';
import {
  syncBookmarkLibraryStart,
  syncBookmarkLibraryCancel,
} from '../../../common/actions/bookmarkLibrary';
import {
  classifyStart,
  classifyStop,
} from '../../../common/actions/classifications';
import {
  computeCounts,
  computeTagTop,
  computeAuthorTop,
  computeYearDist,
  computeLengthDist,
} from '../../../common/helpers/bookmarkLibraryStats';
import {
  buildTasteProfile,
  buildTasteSummaryPrompt,
} from '../../../common/helpers/tasteProfile';
import { sendChatRequest } from '../../../common/helpers/llmClient';
import { SCREENS } from '../../../common/constants';
import { globalStyleVariables } from '../../../styles';

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  cardContent: {
    padding: 16,
  },
  syncRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  progressContainer: {
    marginVertical: 6,
  },
  statRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginVertical: 8,
  },
  statBox: {
    alignItems: 'center',
  },
  statNumber: {
    fontSize: 20,
    fontWeight: 'bold',
    color: globalStyleVariables.PRIMARY_COLOR,
  },
  chipContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 8,
  },
  chip: {
    margin: 4,
  },
  listRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
});

const CollectionStats = ({ navigation }) => {
  const dispatch = useDispatch();
  const theme = useTheme();
  const { i18n } = useLocalization();

  const [mainTab, setMainTab] = useState('stats'); // 'stats' | 'search' | 'grouping' | 'rules'

  const { syncing, progress, lastSyncedAt, error, items } = useSelector(
    (state) => state.bookmarkLibrary,
  );
  const aiSettings = useSelector((state) => state.aiSettings);
  const classifications = useSelector((state) => state.classifications);

  const itemList = useMemo(
    () => (Array.isArray(items) ? items : Object.values(items || {})),
    [items],
  );
  const counts = useMemo(() => computeCounts(itemList), [itemList]);
  const topTags = useMemo(() => computeTagTop(itemList, 15), [itemList]);
  const topAuthors = useMemo(() => computeAuthorTop(itemList, 10), [itemList]);
  const yearDist = useMemo(() => computeYearDist(itemList), [itemList]);
  const lengthDist = useMemo(() => computeLengthDist(itemList), [itemList]);

  const hasAiConfig = Boolean(aiSettings.baseUrl && aiSettings.apiKey);
  const classifiedCount = Object.keys(classifications.items || {}).length;

  const categoryCounts = useMemo(() => {
    const map = {};
    (classifications.categories || []).forEach((c) => {
      map[c] = 0;
    });
    Object.values(classifications.items || {}).forEach((cat) => {
      map[cat] = (map[cat] || 0) + 1;
    });
    return Object.entries(map).filter(([, count]) => count > 0);
  }, [classifications]);

  const [tasteSummary, setTasteSummary] = useState('');
  const [isGeneratingTasteSummary, setIsGeneratingTasteSummary] = useState(
    false,
  );

  const tasteProfile = useMemo(
    () => buildTasteProfile(items, classifications.items || {}),
    [items, classifications.items],
  );

  const handleOnPressSync = () => {
    if (syncing) {
      dispatch(syncBookmarkLibraryCancel());
    } else {
      dispatch(syncBookmarkLibraryStart());
    }
  };

  const handleOnPressClassify = () => {
    if (classifications.classifying) {
      dispatch(classifyStop());
    } else {
      dispatch(classifyStart());
    }
  };

  const handleOnPressGenerateTaste = async () => {
    if (!hasAiConfig || tasteProfile.total === 0) return;
    setIsGeneratingTasteSummary(true);
    try {
      const messages = buildTasteSummaryPrompt(tasteProfile);
      const response = await sendChatRequest(aiSettings, messages, {
        temperature: 0.7,
      });
      const text =
        response &&
        response.choices &&
        response.choices[0] &&
        response.choices[0].message &&
        response.choices[0].message.content;
      if (text) {
        setTasteSummary(text.trim());
      }
    } catch (err) {
      Alert.alert(
        i18n.aiSettingsTitle,
        `${i18n.aiSettingsTestFailure}\n${err.message}`,
      );
    } finally {
      setIsGeneratingTasteSummary(false);
    }
  };

  const handleOnPressOpenAiSettings = () => {
    if (navigation) {
      navigation.navigate(SCREENS.AISettings);
    }
  };

  return (
    <TopInsetView
      style={[styles.container, { backgroundColor: theme.colors.background }]}
    >
      <GlassBackground />
      <SegmentBar
        items={[
          { key: 'stats', title: i18n.collectionTabStats },
          { key: 'search', title: i18n.collectionTabSearch },
          { key: 'grouping', title: i18n.collectionTabGrouping },
          { key: 'rules', title: i18n.collectionTabRules },
        ]}
        selected={mainTab}
        onSelect={setMainTab}
      />

      {mainTab === 'search' && (
        <CollectionSearchSection navigation={navigation} />
      )}
      {mainTab === 'grouping' && (
        <CollectionGroupingSection navigation={navigation} />
      )}
      {mainTab === 'rules' && (
        <CollectionRulesSection navigation={navigation} />
      )}

      {mainTab === 'stats' && (
        <ScrollView style={styles.container}>
          <Card>
            <View style={styles.cardContent}>
              <View style={styles.syncRow}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Subheading>{i18n.collectionStatsTitle}</Subheading>
                  {lastSyncedAt ? (
                    <Caption>
                      {i18n.collectionStatsLastSynced}:{' '}
                      {new Date(lastSyncedAt).toLocaleString()}
                    </Caption>
                  ) : null}
                  {error ? (
                    <Caption style={{ color: theme.colors.error }}>
                      {String(error)}
                    </Caption>
                  ) : null}
                </View>
                <Button
                  mode={syncing ? 'outlined' : 'contained'}
                  buttonColor={syncing ? undefined : globalStyleVariables.PRIMARY_COLOR}
                  textColor={syncing ? globalStyleVariables.PRIMARY_COLOR : '#fff'}
                  loading={syncing}
                  onPress={handleOnPressSync}
                >
                  {syncing
                    ? i18n.collectionStatsCancel
                    : i18n.collectionStatsSync}
                </Button>
              </View>

              {syncing && (
                <View style={styles.progressContainer}>
                  <ProgressBar
                    indeterminate={progress.pagesDone === 0}
                    progress={0.5}
                    color={globalStyleVariables.PRIMARY_COLOR}
                  />
                  <Caption>
                    {i18n.collectionStatsSyncing} ({progress.itemsSynced}{' '}
                    {i18n.worksCount})
                  </Caption>
                </View>
              )}
            </View>
          </Card>

          <Card>
            <View style={styles.cardContent}>
              <View style={styles.syncRow}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Subheading>{i18n.collectionStatsAiClassify}</Subheading>
                  <Caption>
                    {i18n.formatString(
                      i18n.collectionStatsAiClassifiedCount,
                      classifiedCount,
                      counts.total,
                    )}
                  </Caption>
                  {classifications.error ? (
                    <Caption style={{ color: theme.colors.error }}>
                      {String(classifications.error)}
                    </Caption>
                  ) : null}
                </View>
                {hasAiConfig ? (
                  <Button
                    mode={classifications.classifying ? 'outlined' : 'contained'}
                    buttonColor={
                      classifications.classifying
                        ? undefined
                        : globalStyleVariables.PRIMARY_COLOR
                    }
                    textColor={
                      classifications.classifying
                        ? globalStyleVariables.PRIMARY_COLOR
                        : '#fff'
                    }
                    loading={classifications.classifying}
                    disabled={counts.total === 0}
                    onPress={handleOnPressClassify}
                  >
                    {classifications.classifying
                      ? i18n.collectionStatsCancel
                      : i18n.collectionStatsAiClassify}
                  </Button>
                ) : (
                  <Button
                    mode="outlined"
                    textColor={globalStyleVariables.PRIMARY_COLOR}
                    onPress={handleOnPressOpenAiSettings}
                  >
                    {i18n.collectionStatsAiClassifyConfigPrompt}
                  </Button>
                )}
              </View>

              {classifications.classifying && (
                <View style={styles.progressContainer}>
                  <ProgressBar
                    progress={
                      classifications.progress.total > 0
                        ? classifications.progress.done /
                          classifications.progress.total
                        : 0.5
                    }
                    color={globalStyleVariables.PRIMARY_COLOR}
                  />
                  <Caption>
                    {i18n.formatString(
                      i18n.collectionStatsAiClassifyProgress,
                      classifications.progress.done,
                      classifications.progress.total,
                    )}
                  </Caption>
                </View>
              )}

              {categoryCounts.length > 0 && (
                <View style={styles.chipContainer}>
                  {categoryCounts.map(([name, count]) => (
                    <Chip key={name} style={styles.chip}>
                      {name} ({count})
                    </Chip>
                  ))}
                </View>
              )}
            </View>
          </Card>

          <Card>
            <View style={styles.cardContent}>
              <View style={styles.syncRow}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Subheading>{i18n.collectionTasteTitle}</Subheading>
                  <Caption>
                    {hasAiConfig
                      ? `${tasteProfile.total} 件作品偏好分析`
                      : i18n.collectionStatsAiClassifyConfigPrompt}
                  </Caption>
                </View>
                {hasAiConfig && (
                  <Button
                    mode="outlined"
                    compact
                    textColor={globalStyleVariables.PRIMARY_COLOR}
                    loading={isGeneratingTasteSummary}
                    disabled={
                      isGeneratingTasteSummary || tasteProfile.total === 0
                    }
                    onPress={handleOnPressGenerateTaste}
                  >
                    {i18n.collectionTasteGenerate}
                  </Button>
                )}
              </View>
              {tasteSummary ? (
                <Text style={{ marginTop: 8, lineHeight: 20 }}>
                  {tasteSummary}
                </Text>
              ) : null}
            </View>
          </Card>

          <Card>
            <View style={styles.cardContent}>
              <Subheading>{i18n.collectionStatsTotal}</Subheading>
              <View style={styles.statRow}>
                <View style={styles.statBox}>
                  <Text style={styles.statNumber}>{counts.total}</Text>
                  <Caption>{i18n.collectionStatsTotal}</Caption>
                </View>
                <View style={styles.statBox}>
                  <Text style={styles.statNumber}>{counts.illusts}</Text>
                  <Caption>{i18n.userIllusts}</Caption>
                </View>
                <View style={styles.statBox}>
                  <Text style={styles.statNumber}>{counts.novels}</Text>
                  <Caption>{i18n.userNovels}</Caption>
                </View>
                <View style={styles.statBox}>
                  <Text style={styles.statNumber}>{counts.public}</Text>
                  <Caption>{i18n.illustrationPublic}</Caption>
                </View>
                <View style={styles.statBox}>
                  <Text style={styles.statNumber}>{counts.private}</Text>
                  <Caption>{i18n.illustrationPrivate}</Caption>
                </View>
              </View>
            </View>
          </Card>

          {topTags.length > 0 && (
            <Card>
              <View style={styles.cardContent}>
                <Subheading>{i18n.collectionStatsTopTags}</Subheading>
                <View style={styles.chipContainer}>
                  {topTags.map((tag) => (
                    <Chip key={tag.name} style={styles.chip}>
                      {tag.name} ({tag.count})
                    </Chip>
                  ))}
                </View>
              </View>
            </Card>
          )}

          {topAuthors.length > 0 && (
            <Card>
              <View style={styles.cardContent}>
                <Subheading>{i18n.collectionStatsTopAuthors}</Subheading>
                {topAuthors.map((author) => (
                  <View key={author.userId} style={styles.listRow}>
                    <Text>{author.userName || `User ${author.userId}`}</Text>
                    <Caption>
                      {author.count} {i18n.worksCount}
                    </Caption>
                  </View>
                ))}
              </View>
            </Card>
          )}

          {yearDist.length > 0 && (
            <Card>
              <View style={styles.cardContent}>
                <Subheading>{i18n.collectionStatsYearDist}</Subheading>
                {yearDist.map((item) => (
                  <View key={item.year} style={styles.listRow}>
                    <Text>{item.year}</Text>
                    <Caption>
                      {item.count} {i18n.worksCount}
                    </Caption>
                  </View>
                ))}
              </View>
            </Card>
          )}

          {counts.novels > 0 && (
            <Card>
              <View style={styles.cardContent}>
                <Subheading>{i18n.collectionStatsLengthDist}</Subheading>
                <View style={styles.listRow}>
                  <Text>{i18n.collectionStatsLengthShort}</Text>
                  <Caption>
                    {lengthDist.short} {i18n.worksCount}
                  </Caption>
                </View>
                <View style={styles.listRow}>
                  <Text>{i18n.collectionStatsLengthMedium}</Text>
                  <Caption>
                    {lengthDist.medium} {i18n.worksCount}
                  </Caption>
                </View>
                <View style={styles.listRow}>
                  <Text>{i18n.collectionStatsLengthLong}</Text>
                  <Caption>
                    {lengthDist.long} {i18n.worksCount}
                  </Caption>
                </View>
                <View style={styles.listRow}>
                  <Text>{i18n.collectionStatsLengthExtraLong}</Text>
                  <Caption>
                    {lengthDist.extraLong} {i18n.worksCount}
                  </Caption>
                </View>
              </View>
            </Card>
          )}

          <Card>
            <View style={styles.cardContent}>
              <Subheading>{i18n.backup}</Subheading>
              <CollectionExportSection />
            </View>
          </Card>
          <BottomInset />
        </ScrollView>
      )}
    </TopInsetView>
  );
};

export default CollectionStats;
