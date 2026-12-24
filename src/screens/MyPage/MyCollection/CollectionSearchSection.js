import React, { useState, useMemo } from 'react';
import { StyleSheet, View, FlatList, ScrollView, Alert } from 'react-native';
import { useSelector } from 'react-redux';
import {
  TextInput,
  Button,
  Chip,
  Caption,
  Divider,
  Subheading,
} from 'react-native-paper';
import { useLocalization } from '../../../components/Localization';
import BottomInset from '../../../components/BottomInset';
import { Card } from '../../../components/GroupedList';
import PXListItem from '../../../components/PXListItem';
import EmptyStateView from '../../../components/EmptyStateView';
import {
  searchBookmarksLocally,
  buildNaturalLanguageSearchPrompt,
} from '../../../common/helpers/bookmarkSmartSearch';
import {
  sendChatRequest,
  extractJsonContent,
} from '../../../common/helpers/llmClient';
import { SCREENS } from '../../../common/constants';
import {
  getBookmarkItemKey,
  getClassificationForItem,
} from '../../../common/helpers/bookmarkItemKey';
import { globalStyleVariables } from '../../../styles';

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  searchBox: {
    padding: 12,
  },
  input: {
    marginBottom: 8,
    backgroundColor: 'transparent',
  },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  filtersContainer: {
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 4,
  },
  chipLabel: {
    width: 60,
    fontSize: 12,
  },
  chipScroll: {
    flex: 1,
  },
  chip: {
    marginRight: 6,
  },
  aiFilters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  resultHeader: {
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
});

const CollectionSearchSection = ({ navigation }) => {
  const { i18n } = useLocalization();

  const items = useSelector((state) => state.bookmarkLibrary.items);
  const aiSettings = useSelector((state) => state.aiSettings);
  const classifications = useSelector((state) => state.classifications);

  const [query, setQuery] = useState('');
  const [type, setType] = useState('all');
  const [restrict, setRestrict] = useState('all');
  const [minBookmarks, setMinBookmarks] = useState(null);
  const [sort, setSort] = useState('newest');
  const [selectedCategory, setSelectedCategory] = useState('all');
  // Only the AI sets these.
  const [moreFilters, setMoreFilters] = useState({});
  const [isAiSearching, setAiSearching] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  const hasAiConfig = Boolean(aiSettings.baseUrl && aiSettings.apiKey);

  const searchResults = useMemo(() => {
    const options = {
      type,
      restrict,
      minBookmarks,
      sort,
      category: selectedCategory,
      ...moreFilters,
    };
    return searchBookmarksLocally(
      items,
      query,
      options,
      classifications.items || {},
    );
  }, [
    items,
    query,
    type,
    restrict,
    minBookmarks,
    sort,
    selectedCategory,
    moreFilters,
    classifications.items,
  ]);

  const handleOnPressAiSearch = async () => {
    if (!query.trim()) {
      Alert.alert(i18n.aiSettingsTitle, i18n.collectionSearchAiEmptyQuery);
      return;
    }
    setAiSearching(true);
    try {
      const messages = buildNaturalLanguageSearchPrompt(
        query.trim(),
        classifications.categories || [],
      );
      const response = await sendChatRequest(aiSettings, messages, {
        temperature: 0.1,
      });
      const filter = extractJsonContent(response);

      if (filter) {
        // What the answer leaves out is not wanted, also not the sentence
        // itself as a keyword.
        const { year, minTextLength, maxTextLength } = filter;
        setQuery(filter.query || '');
        setType(filter.type || 'all');
        setRestrict(filter.restrict || 'all');
        setMinBookmarks(filter.minBookmarks || null);
        setSort(filter.sort || 'newest');
        setSelectedCategory(filter.category || 'all');
        setMoreFilters({
          year: year || undefined,
          minTextLength: minTextLength || undefined,
          maxTextLength: maxTextLength || undefined,
        });
        setShowFilters(true);
      }
    } catch (err) {
      Alert.alert(
        i18n.aiSettingsTitle,
        `${i18n.aiSettingsTestFailure}\n${err.message}`,
      );
    } finally {
      setAiSearching(false);
    }
  };

  const aiFilters = [
    selectedCategory !== 'all' && {
      label: selectedCategory,
      clear: () => setSelectedCategory('all'),
    },
    ...Object.keys(moreFilters)
      .filter((name) => moreFilters[name])
      .map((name) => ({
        label: {
          year: `${moreFilters.year}`,
          minTextLength: `≥ ${moreFilters.minTextLength}字`,
          maxTextLength: `≤ ${moreFilters.maxTextLength}字`,
        }[name],
        clear: () => setMoreFilters({ ...moreFilters, [name]: undefined }),
      })),
  ].filter(Boolean);

  const handleOnPressItem = (item) => {
    if (!navigation) return;
    if (item.type === 'novel') {
      navigation.navigate(SCREENS.NovelDetail, {
        novelId: item.id,
        id: item.id,
      });
    } else {
      navigation.navigate(SCREENS.Detail, {
        illustId: item.id,
      });
    }
  };

  const renderItem = ({ item }) => {
    const typeLabel =
      item.type === 'novel' ? i18n.userNovels : i18n.userIllusts;
    const cat = getClassificationForItem(classifications.items, item);
    const descParts = [
      `${typeLabel} · ${item.userName || ''}`,
      item.totalBookmarks ? `♥ ${item.totalBookmarks}` : null,
      item.textLength ? `${item.textLength}字` : null,
      cat ? `[${cat}]` : null,
    ].filter(Boolean);

    return (
      <PXListItem
        key={getBookmarkItemKey(item)}
        title={item.title}
        description={descParts.join(' · ')}
        onPress={() => handleOnPressItem(item)}
      />
    );
  };

  return (
    <View style={styles.container}>
      <Card>
        <View style={styles.searchBox}>
          <TextInput
            mode="outlined"
            placeholder={i18n.collectionSearchPlaceholder}
            value={query}
            onChangeText={setQuery}
            style={styles.input}
          />
          <View style={styles.buttonRow}>
            <Button
              mode="text"
              compact
              textColor={globalStyleVariables.PRIMARY_COLOR}
              onPress={() => setShowFilters(!showFilters)}
            >
              {showFilters
                ? i18n.collectionSearchHideFilters
                : i18n.collectionSearchShowFilters}
            </Button>
            {hasAiConfig && (
              <Button
                mode="contained"
                compact
                buttonColor={globalStyleVariables.PRIMARY_COLOR}
                loading={isAiSearching}
                disabled={isAiSearching}
                onPress={handleOnPressAiSearch}
              >
                {i18n.collectionSearchAiParse}
              </Button>
            )}
          </View>
        </View>
      </Card>

      {showFilters && (
        <Card>
          <View style={styles.filtersContainer}>
            <View style={styles.chipRow}>
              <Caption style={styles.chipLabel}>{i18n.searchTarget}:</Caption>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.chipScroll}
              >
                <Chip
                  selected={type === 'all'}
                  style={styles.chip}
                  onPress={() => setType('all')}
                >
                  {i18n.searchPeriodAll}
                </Chip>
                <Chip
                  selected={type === 'illust'}
                  style={styles.chip}
                  onPress={() => setType('illust')}
                >
                  {i18n.userIllusts}
                </Chip>
                <Chip
                  selected={type === 'novel'}
                  style={styles.chip}
                  onPress={() => setType('novel')}
                >
                  {i18n.userNovels}
                </Chip>
              </ScrollView>
            </View>

            <View style={styles.chipRow}>
              <Caption style={styles.chipLabel}>{i18n.visibility}:</Caption>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.chipScroll}
              >
                <Chip
                  selected={restrict === 'all'}
                  style={styles.chip}
                  onPress={() => setRestrict('all')}
                >
                  {i18n.searchPeriodAll}
                </Chip>
                <Chip
                  selected={restrict === 'public'}
                  style={styles.chip}
                  onPress={() => setRestrict('public')}
                >
                  {i18n.illustrationPublic}
                </Chip>
                <Chip
                  selected={restrict === 'private'}
                  style={styles.chip}
                  onPress={() => setRestrict('private')}
                >
                  {i18n.illustrationPrivate}
                </Chip>
              </ScrollView>
            </View>

            <View style={styles.chipRow}>
              <Caption style={styles.chipLabel}>{i18n.collection}:</Caption>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.chipScroll}
              >
                <Chip
                  selected={minBookmarks === null}
                  style={styles.chip}
                  onPress={() => setMinBookmarks(null)}
                >
                  {i18n.searchPeriodAll}
                </Chip>
                <Chip
                  selected={minBookmarks === 500}
                  style={styles.chip}
                  onPress={() => setMinBookmarks(500)}
                >
                  500+
                </Chip>
                <Chip
                  selected={minBookmarks === 1000}
                  style={styles.chip}
                  onPress={() => setMinBookmarks(1000)}
                >
                  1000+
                </Chip>
                <Chip
                  selected={minBookmarks === 5000}
                  style={styles.chip}
                  onPress={() => setMinBookmarks(5000)}
                >
                  5000+
                </Chip>
              </ScrollView>
            </View>

            <View style={styles.chipRow}>
              <Caption style={styles.chipLabel}>{i18n.searchOrder}:</Caption>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.chipScroll}
              >
                <Chip
                  selected={sort === 'newest'}
                  style={styles.chip}
                  onPress={() => setSort('newest')}
                >
                  {i18n.collectionSortNewest}
                </Chip>
                <Chip
                  selected={sort === 'oldest'}
                  style={styles.chip}
                  onPress={() => setSort('oldest')}
                >
                  {i18n.collectionSortOldest}
                </Chip>
                <Chip
                  selected={sort === 'popularity'}
                  style={styles.chip}
                  onPress={() => setSort('popularity')}
                >
                  {i18n.collectionSortPopularity}
                </Chip>
                <Chip
                  selected={sort === 'length'}
                  style={styles.chip}
                  onPress={() => setSort('length')}
                >
                  {i18n.collectionSortLength}
                </Chip>
              </ScrollView>
            </View>
          </View>
        </Card>
      )}

      {aiFilters.length > 0 && (
        <View style={[styles.filtersContainer, styles.aiFilters]}>
          {aiFilters.map(({ label, clear }) => (
            <Chip
              key={label}
              style={styles.chip}
              onPress={clear}
              onClose={clear}
            >
              {label}
            </Chip>
          ))}
        </View>
      )}

      <View style={styles.resultHeader}>
        <Subheading>
          {i18n.formatString(
            i18n.collectionSearchResultsCount,
            searchResults.length,
          )}
        </Subheading>
      </View>

      {searchResults.length === 0 ? (
        <EmptyStateView
          iconName="search"
          iconType="font-awesome"
          title={i18n.noSearchResult}
        />
      ) : (
        <FlatList
          data={searchResults}
          keyExtractor={(item) => getBookmarkItemKey(item)}
          renderItem={renderItem}
          ItemSeparatorComponent={Divider}
          ListFooterComponent={BottomInset}
        />
      )}
    </View>
  );
};

export default CollectionSearchSection;
