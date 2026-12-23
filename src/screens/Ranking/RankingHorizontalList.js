import React, { Component } from 'react';
import { View, StyleSheet, FlatList } from 'react-native';
import { connect } from 'react-redux';
import { withTheme, Text } from 'react-native-paper';
import Icon from 'react-native-vector-icons/FontAwesome';
import IllustItem from '../../components/IllustItem';
import PXTouchable from '../../components/PXTouchable';
import Loader from '../../components/Loader';
import LoadFailedView from '../../components/LoadFailedView';
import { connectLocalization } from '../../components/Localization';
import withWindowWidth from '../../components/withWindowWidth';
import { getResponsiveGridColumns } from '../../common/helpers/gridColumns';
import * as rankingActionCreators from '../../common/actions/ranking';
import { makeGetIllustRankingItems } from '../../common/selectors';
import { SCREENS, RANKING_TYPES } from '../../common/constants';
import { globalStyleVariables } from '../../styles';

const ITEM_HORIZONTAL_PADDING = 5;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 10,
  },
  image: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    resizeMode: 'contain',
  },
  sliderContainer: {
    paddingHorizontal: ITEM_HORIZONTAL_PADDING,
  },
  titleContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  title: {
    fontWeight: 'bold',
  },
  viewMoreContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  chevronIcon: {
    marginLeft: 5,
  },
});

class RankingHorizontalList extends Component {
  componentDidMount() {
    const { rankingMode, options, fetchRanking, clearRanking, items } = this.props;
    if (items && items.length) {
      return;
    }
    clearRanking(rankingMode);
    fetchRanking(rankingMode, options);
  }

  componentDidUpdate(prevProps) {
    const { refreshing, onRefreshSuccess } = this.props;
    const { refreshing: prevRefreshing } = prevProps;
    if (refreshing && refreshing !== prevRefreshing) {
      this.handleOnRefresh();
      if (onRefreshSuccess) {
        onRefreshSuccess();
      }
    }
  }

  handleOnRefresh = () => {
    const { rankingMode, fetchRanking, clearRanking } = this.props;
    clearRanking(rankingMode);
    fetchRanking(rankingMode, null, null, true);
  };

  handleOnPressViewMore = () => {
    const {
      navigation: { navigate },
      rankingType,
    } = this.props;
    navigate(SCREENS.Ranking, {
      rankingType,
    });
  };

  handleOnPressItem = (item) => {
    const {
      items,
      navigation: { push },
    } = this.props;
    const index = items.findIndex((i) => i.id === item.id);
    push(SCREENS.Detail, {
      items,
      index,
    });
  };

  mapRankingTypeString = (rankingType) => {
    const { i18n } = this.props;
    switch (rankingType) {
      case RANKING_TYPES.ILLUST:
        return i18n.illustration;
      case RANKING_TYPES.MANGA:
        return i18n.manga;
      default:
        return '';
    }
  };

  renderItem = ({ item, index }) => {
    const { windowWidth } = this.props;
    const columns = getResponsiveGridColumns(
      windowWidth ?? globalStyleVariables.getWindowWidth(),
    );
    const itemWidth =
      (windowWidth ?? globalStyleVariables.getWindowWidth()) / columns +
      ITEM_HORIZONTAL_PADDING * 2;
    return (
      <View
        style={[
          styles.sliderContainer,
          { width: itemWidth, height: itemWidth },
        ]}
      >
        <IllustItem
          key={item.id}
          illustId={item.id}
          index={index}
          numColumns={columns}
          windowWidth={windowWidth}
          onPressItem={() => this.handleOnPressItem(item)}
        />
      </View>
    );
  };

  render() {
    const {
      ranking: { loading, loaded, error },
      items,
      rankingType,
      i18n,
      theme,
      windowWidth,
    } = this.props;
    const currentWidth = windowWidth ?? globalStyleVariables.getWindowWidth();
    const columns = getResponsiveGridColumns(currentWidth);
    const itemWidth = currentWidth / columns + ITEM_HORIZONTAL_PADDING * 2;
    return (
      <View style={styles.container}>
        <View style={styles.titleContainer}>
          <Text style={styles.title}>
            {this.mapRankingTypeString(rankingType)}
          </Text>
          <PXTouchable
            hitSlop={{ top: 20, left: 20, bottom: 20, right: 20 }}
            style={styles.viewMoreContainer}
            onPress={this.handleOnPressViewMore}
          >
            <Text>{i18n.viewMore}</Text>
            <Icon
              name="chevron-right"
              style={styles.chevronIcon}
              color={theme.colors.text}
            />
          </PXTouchable>
        </View>
        {loading && <Loader />}
        {error && !loading && !loaded && (
          <LoadFailedView onRetry={this.handleOnRefresh} />
        )}
        {loaded && (
          <FlatList
            horizontal
            data={items}
            renderItem={this.renderItem}
            keyExtractor={(item) => item.id.toString()}
            showsHorizontalScrollIndicator={false}
            snapToInterval={itemWidth}
            decelerationRate="fast"
          />
        )}
      </View>
    );
  }
}

export default withTheme(
  connectLocalization(
    withWindowWidth(
      connect(() => {
        const getRankingItems = makeGetIllustRankingItems();
        return (state, props) => {
          const { ranking } = state;
          return {
            ranking: props.ranking || ranking[props.rankingMode],
            items: props.items || getRankingItems(state, props),
          };
        };
      }, rankingActionCreators)(RankingHorizontalList),
    ),
  ),
);
