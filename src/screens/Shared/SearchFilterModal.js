/* eslint-disable camelcase */

import React, { Component } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { connect } from 'react-redux';
import qs from 'qs';
import { withTheme, Button } from 'react-native-paper';
import { connectLocalization } from '../../components/Localization';
import {
  GlassBackground,
  ListGroup,
  rowChevron,
  rowIcon,
} from '../../components/GroupedList';
import PXListItem from '../../components/PXListItem';
import SingleChoiceDialog from '../../components/SingleChoiceDialog';
import TextInputDialog from '../../components/TextInputDialog';
import SearchIllustsBookmarkRangesPickerDialog from '../../components/SearchIllustsBookmarkRangesPickerDialog';
import SearchNovelsBookmarkRangesPickerDialog from '../../components/SearchNovelsBookmarkRangesPickerDialog';
import {
  SEARCH_TYPES,
  SEARCH_PERIOD_TYPES,
  SCREENS,
} from '../../common/constants';
import { mapSearchAiTypeToAiType } from '../../common/helpers/searchOptions';
import { globalStyles } from '../../styles';

const FILTER_ICONS = {
  target: 'locate-outline',
  period: 'calendar-outline',
  bookmarkCountsTag: 'pricetag-outline',
  minBookmarks: 'bookmark-outline',
  sort: 'swap-vertical-outline',
  aiType: 'sparkles-outline',
  excludeKeywords: 'remove-circle-outline',
  likes: 'heart-outline',
};

const SCOPE_FILTER_KEYS = [
  'target',
  'period',
  'bookmarkCountsTag',
  'minBookmarks',
];

const styles = StyleSheet.create({
  listContainer: {
    flex: 1,
  },
  listContent: {
    paddingBottom: 16,
  },
  searchFilterButtonContainer: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  applyButton: {
    borderRadius: 24,
  },
  applyButtonContent: {
    paddingVertical: 4,
  },
});

class SearchFilterModal extends Component {
  constructor(props) {
    super(props);
    const {
      searchFilter: {
        search_target,
        period,
        sort,
        start_date,
        end_date,
        bookmark_num_min,
        bookmark_num_max,
        bookmarkCountsTag,
        minBookmarks,
        excludeKeywords,
        search_ai_type,
      },
    } = props.route.params;
    this.state = {
      target: search_target || 'partial_match_for_tags',
      period: period || SEARCH_PERIOD_TYPES.ALL,
      bookmarkCountsTag: bookmarkCountsTag || '',
      sort: sort || 'date_desc',
      startDate: start_date,
      endDate: end_date,
      minBookmarks: (minBookmarks && String(minBookmarks)) || '',
      excludeKeywords: excludeKeywords || '',
      aiType: mapSearchAiTypeToAiType(search_ai_type),
      isOpenExcludeKeywordsDialog: false,
      likes: this.getSelectedLikesFilterValue(
        bookmark_num_min,
        bookmark_num_max,
      ),
      bookmarkNumMin: bookmark_num_min,
      bookmarkNumMax: bookmark_num_max,
      selectedFilterType: null,
      selectedPickerValue: null,
      filterList: this.getFilterList(true),
    };
  }

  getFilterList = (init) => {
    const { i18n, user, route } = this.props;
    // const { startDate, endDate } = this.state;
    const {
      searchFilter: { start_date, end_date },
      searchType,
    } = route.params;
    let targetOptions;
    if (searchType === SEARCH_TYPES.ILLUST) {
      targetOptions = [
        {
          value: 'partial_match_for_tags',
          label: i18n.searchTargetTagPartial,
        },
        {
          value: 'exact_match_for_tags',
          label: i18n.searchTargetTagExact,
        },
        {
          value: 'title_and_caption',
          label: i18n.searchTargetTitleCaption,
        },
      ];
    } else {
      targetOptions = [
        {
          value: 'partial_match_for_tags',
          label: i18n.searchTargetTagPartial,
        },
        {
          value: 'exact_match_for_tags',
          label: i18n.searchTargetTagExact,
        },
        {
          value: 'text',
          label: i18n.searchTargetText,
        },
        {
          value: 'keyword',
          label: i18n.searchTargetKeyword,
        },
      ];
    }
    const bookmarkCountsTagOptions = [
      {
        value: '',
        label: i18n.searchBookmarkCountsTagAll,
      },
      {
        value: '100users入り',
        label: '100users入り',
      },
      {
        value: '500users入り',
        label: '500users入り',
      },
      {
        value: '1000users入り',
        label: '1000users入り',
      },
      {
        value: '5000users入り',
        label: '5000users入り',
      },
      {
        value: '10000users入り',
        label: '10000users入り',
      },
      {
        value: '30000users入り',
        label: '30000users入り',
      },
      {
        value: '50000users入り',
        label: '50000users入り',
      },
      {
        value: '100000users入り',
        label: '100000users入り',
      },
    ];
    const extraPeriodOption = {};
    if (init) {
      if (start_date && end_date) {
        extraPeriodOption.value = SEARCH_PERIOD_TYPES.CUSTOM_DATE;
        extraPeriodOption.label = `${start_date} - ${end_date}`;
      }
    } else if (this.state.startDate && this.state.endDate) {
      extraPeriodOption.value = SEARCH_PERIOD_TYPES.CUSTOM_DATE;
      extraPeriodOption.label = `${this.state.startDate} - ${this.state.endDate}`;
    }
    let periodOptions = [
      {
        value: SEARCH_PERIOD_TYPES.ALL,
        label: i18n.searchPeriodAll,
      },
      {
        value: SEARCH_PERIOD_TYPES.LAST_DAY,
        label: i18n.searchPeriodLastDay,
      },
      {
        value: SEARCH_PERIOD_TYPES.LAST_WEEK,
        label: i18n.searchPeriodLastWeek,
      },
      {
        value: SEARCH_PERIOD_TYPES.LAST_MONTH,
        label: i18n.searchPeriodLastMonth,
      },
      {
        value: SEARCH_PERIOD_TYPES.LAST_HALF_YEAR,
        label: i18n.searchPeriodLastHalfYear,
      },
      {
        value: SEARCH_PERIOD_TYPES.LAST_YEAR,
        label: i18n.searchPeriodLastYear,
      },
      {
        value: SEARCH_PERIOD_TYPES.DATE,
        label: i18n.searchPeriodSpecifyDate,
      },
    ];
    if (extraPeriodOption.value) {
      periodOptions = [extraPeriodOption, ...periodOptions];
    }
    const filterOptions = [
      {
        key: 'target',
        options: targetOptions,
      },
      {
        key: 'period',
        options: periodOptions,
      },
      {
        key: 'bookmarkCountsTag',
        options: bookmarkCountsTagOptions,
      },
      {
        key: 'minBookmarks',
        options: [
          {
            value: '',
            label: i18n.searchMinBookmarksAll,
          },
          {
            value: '100',
            label: '100',
          },
          {
            value: '300',
            label: '300',
          },
          {
            value: '500',
            label: '500',
          },
          {
            value: '1000',
            label: '1000',
          },
          {
            value: '3000',
            label: '3000',
          },
          {
            value: '5000',
            label: '5000',
          },
          {
            value: '10000',
            label: '10000',
          },
        ],
      },
      {
        key: 'sort',
        options: [
          {
            value: 'date_desc',
            label: i18n.searchOrderNewest,
          },
          {
            value: 'date_asc',
            label: i18n.searchOrderOldest,
          },
          {
            value: 'popularity',
            label: i18n.searchOrderPopularity,
          },
        ],
      },
      {
        key: 'aiType',
        options: [
          {
            value: 'all',
            label: i18n.searchAiTypeAll,
          },
          {
            value: 'hide',
            label: i18n.searchAiTypeHide,
          },
          {
            value: 'only',
            label: i18n.searchAiTypeOnly,
          },
        ],
      },
      {
        key: 'excludeKeywords',
        options: [],
      },
    ];
    if (user.is_premium) {
      filterOptions.push({
        key: 'likes',
        options: [
          {
            value: null,
            label: i18n.searchLikesAll,
          },
        ],
      });
    }
    return filterOptions;
  };

  getSearchTypeName = (type) => {
    const { i18n } = this.props;
    switch (type) {
      case 'target':
        return i18n.searchTarget;
      case 'bookmarkCountsTag':
        return i18n.searchBookmarkCountsTag;
      case 'minBookmarks':
        return i18n.searchMinBookmarks;
      case 'period':
        return i18n.searchPeriod;
      case 'sort':
        return i18n.searchOrder;
      case 'aiType':
        return i18n.searchAiType;
      case 'excludeKeywords':
        return i18n.searchExcludeKeywords;
      case 'likes':
        return i18n.searchLikes;
      default:
        return '';
    }
  };

  getSelectedFilterName = (key, options) => {
    const { i18n } = this.props;
    const { excludeKeywords } = this.state;
    if (key === 'excludeKeywords') {
      return excludeKeywords || i18n.searchExcludeKeywordsNone;
    }
    if (key !== 'likes') {
      return options.find((o) => o.value === this.state[key]).label;
    }
    const { bookmarkNumMin, bookmarkNumMax } = this.state;
    if (!bookmarkNumMin && !bookmarkNumMax) {
      return i18n.searchLikesAll;
    }
    if (!bookmarkNumMax) {
      return `${bookmarkNumMin}+`;
    }
    return `${bookmarkNumMin} - ${bookmarkNumMax}`;
  };

  getSelectedLikesFilterValue = (bookmarkNumMin, bookmarkNumMax) => {
    if (!bookmarkNumMin && !bookmarkNumMax) {
      return '';
    }
    if (!bookmarkNumMax) {
      return `bookmarkNumMin=${bookmarkNumMin}`;
    }
    return `bookmarkNumMin=${bookmarkNumMin}&bookmarkNumMax=${bookmarkNumMax}`;
  };

  handleOnPressFilterOption = (filterType) => {
    if (filterType === 'excludeKeywords') {
      this.setState({
        isOpenExcludeKeywordsDialog: true,
      });
      return;
    }
    const value = this.state[filterType];
    this.setState({
      selectedFilterType: filterType,
      selectedPickerValue: value,
    });
  };

  handleSubmitExcludeKeywords = (value) => {
    this.setState({
      excludeKeywords: value,
      isOpenExcludeKeywordsDialog: false,
    });
  };

  handleCloseExcludeKeywordsDialog = () => {
    this.setState({
      isOpenExcludeKeywordsDialog: false,
    });
  };

  handleOnOkPickerDialog = (value) => {
    const { selectedFilterType, startDate, endDate } = this.state;
    if (
      selectedFilterType === 'period' &&
      value !== SEARCH_PERIOD_TYPES.CUSTOM_DATE
    ) {
      if (value === SEARCH_PERIOD_TYPES.DATE) {
        const { navigate } = this.props.navigation;
        navigate(SCREENS.SearchFilterPeriodDateModal, {
          onConfirmPeriodDate: this.handleOnConfirmPeriodDate,
          startDate,
          endDate,
        });
        this.setState({
          selectedFilterType: null,
        });
      } else {
        this.setState(
          {
            [selectedFilterType]: value,
            selectedPickerValue: value,
            selectedFilterType: null,
            startDate: null,
            endDate: null,
          },
          () => {
            // The custom range is gone, so it must not be offered any more.
            this.setState({ filterList: this.getFilterList() });
          },
        );
      }
    } else {
      const newState = {
        [selectedFilterType]: value,
        selectedPickerValue: value,
        selectedFilterType: null,
      };
      if (selectedFilterType === 'likes') {
        if (value) {
          const { bookmarkNumMin, bookmarkNumMax } = qs.parse(value);
          newState.bookmarkNumMin = bookmarkNumMin;
          newState.bookmarkNumMax = bookmarkNumMax;
        } else {
          newState.bookmarkNumMin = null;
          newState.bookmarkNumMax = null;
        }
      }
      this.setState(newState);
    }
  };

  handleOnCancelPickerDialog = () => {
    this.setState({
      selectedFilterType: null,
    });
  };

  handleOnConfirmPeriodDate = (startDate, endDate) => {
    const { goBack } = this.props.navigation;
    goBack(null);
    this.setState(
      {
        startDate,
        endDate,
      },
      () => {
        this.setState({
          filterList: this.getFilterList(),
          period: SEARCH_PERIOD_TYPES.CUSTOM_DATE,
          selectedPickerValue: SEARCH_PERIOD_TYPES.CUSTOM_DATE,
        });
      },
    );
  };

  handleOnPressApplyFilter = () => {
    const {
      navigation: { navigate },
    } = this.props;
    const {
      target,
      period,
      sort,
      startDate,
      endDate,
      bookmarkNumMin,
      bookmarkNumMax,
      bookmarkCountsTag,
      minBookmarks,
      excludeKeywords,
      aiType,
    } = this.state;
    navigate(
      SCREENS.SearchResult,
      {
        target,
        period,
        sort,
        startDate,
        endDate,
        bookmarkNumMin,
        bookmarkNumMax,
        bookmarkCountsTag,
        minBookmarks,
        excludeKeywords,
        aiType,
      },
      {
        merge: true,
        pop: true,
      },
    );
  };

  render() {
    const { i18n, navigationStateKey, route, theme } = this.props;
    const { word, searchType } = route.params;
    const {
      selectedFilterType,
      selectedPickerValue,
      filterList,
      target,
      period,
      startDate,
      endDate,
      excludeKeywords,
      isOpenExcludeKeywordsDialog,
    } = this.state;
    const scopeFilters = filterList.filter((list) =>
      SCOPE_FILTER_KEYS.includes(list.key),
    );
    const otherFilters = filterList.filter(
      (list) => !SCOPE_FILTER_KEYS.includes(list.key),
    );
    const renderFilterRow = (list) => (
      <PXListItem
        key={list.key}
        title={this.getSearchTypeName(list.key)}
        description={this.getSelectedFilterName(list.key, list.options)}
        left={rowIcon(FILTER_ICONS[list.key])}
        right={rowChevron}
        onPress={() => this.handleOnPressFilterOption(list.key)}
      />
    );
    return (
      <SafeAreaView
        edges={['left', 'right', 'bottom']}
        style={[
          globalStyles.container,
          { backgroundColor: theme.colors.background },
        ]}
      >
        <GlassBackground />
        <ScrollView
          style={styles.listContainer}
          contentContainerStyle={styles.listContent}
        >
          {scopeFilters.length > 0 && (
            <ListGroup>{scopeFilters.map(renderFilterRow)}</ListGroup>
          )}
          {otherFilters.length > 0 && (
            <ListGroup>{otherFilters.map(renderFilterRow)}</ListGroup>
          )}
        </ScrollView>
        <View style={styles.searchFilterButtonContainer}>
          <Button
            mode="contained"
            style={styles.applyButton}
            contentStyle={styles.applyButtonContent}
            onPress={this.handleOnPressApplyFilter}
          >
            {i18n.searchApplyFilter}
          </Button>
        </View>
        {selectedFilterType && selectedFilterType !== 'likes' && (
          <SingleChoiceDialog
            title={this.getSearchTypeName(selectedFilterType)}
            items={filterList
              .find((f) => f.key === selectedFilterType)
              .options.map((option) => ({
                value: option.value,
                label: option.label,
              }))}
            visible
            scrollable
            selectedItemValue={selectedPickerValue}
            onPressCancel={this.handleOnCancelPickerDialog}
            onPressOk={this.handleOnOkPickerDialog}
          />
        )}
        {selectedFilterType === 'likes' && searchType === SEARCH_TYPES.ILLUST && (
          <SearchIllustsBookmarkRangesPickerDialog
            navigationStateKey={navigationStateKey}
            word={word}
            searchOptions={{
              search_target: target,
              period,
              start_date: startDate,
              end_date: endDate,
            }}
            selectedItemValue={selectedPickerValue}
            onPressCancel={this.handleOnCancelPickerDialog}
            onPressOk={this.handleOnOkPickerDialog}
          />
        )}
        {selectedFilterType === 'likes' && searchType === SEARCH_TYPES.NOVEL && (
          <SearchNovelsBookmarkRangesPickerDialog
            navigationStateKey={navigationStateKey}
            word={word}
            searchOptions={{
              search_target: target,
              period,
              start_date: startDate,
              end_date: endDate,
            }}
            selectedItemValue={selectedPickerValue}
            onPressCancel={this.handleOnCancelPickerDialog}
            onPressOk={this.handleOnOkPickerDialog}
          />
        )}
        {isOpenExcludeKeywordsDialog && (
          <TextInputDialog
            title={i18n.searchExcludeKeywords}
            placeholder={i18n.searchExcludeKeywordsPlaceholder}
            value={excludeKeywords}
            onSubmit={this.handleSubmitExcludeKeywords}
            onClose={this.handleCloseExcludeKeywordsDialog}
          />
        )}
      </SafeAreaView>
    );
  }
}

export default withTheme(
  connectLocalization(
    connect((state, props) => ({
      user: state.auth.user,
      navigationStateKey: props.route.key,
    }))(SearchFilterModal),
  ),
);
