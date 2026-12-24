import React, { useRef, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import TagList from '../../components/TagList';
import SimpleTagList from '../../components/SimpleTagList';
import SearchHistory from '../../components/SearchHistory';
import { TopInsetView } from '../../components/FloatingTop';
import { globalStyles } from '../../styles';
import {
  clearTrendingNovelTags,
  fetchTrendingNovelTags,
} from '../../common/actions/trendingNovelTags';
import { getTrendingNovelTagsItems } from '../../common/selectors';
import { SEARCH_TYPES } from '../../common/constants';
import useScrollToTop from '../../common/hooks/useScrollToTop';

const TrendingNovelTags = ({ onPressSearchHistoryItem, active = true }) => {
  const ref = useRef();
  const inactiveRef = useRef(null);
  const dispatch = useDispatch();
  const trendingNovelTags = useSelector((state) => state.trendingNovelTags);
  const { isShowNovelImage, isShowTrendingNovelTag } = useSelector(
    (state) => state.trendingSearchSettings,
  );
  const items = useSelector(getTrendingNovelTagsItems);
  useScrollToTop(active ? ref : inactiveRef);

  useEffect(() => {
    // A refresh resets `loaded` too, but has already sent its request.
    if (active && !trendingNovelTags.loaded && !trendingNovelTags.loading) {
      dispatch(clearTrendingNovelTags());
      dispatch(fetchTrendingNovelTags());
    }
    // Not on `loading`: a failed request must not send itself again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, active, trendingNovelTags.loaded]);

  const handleOnRefresh = () => {
    dispatch(clearTrendingNovelTags());
    dispatch(fetchTrendingNovelTags(null, true));
  };

  if (!isShowTrendingNovelTag) {
    return (
      <TopInsetView style={globalStyles.container}>
        <SearchHistory onPressItem={onPressSearchHistoryItem} />
      </TopInsetView>
    );
  }
  const Comp = isShowNovelImage ? TagList : SimpleTagList;
  return (
    <Comp
      ref={ref}
      data={{ ...trendingNovelTags, items }}
      onRefresh={handleOnRefresh}
      searchType={SEARCH_TYPES.NOVEL}
    />
  );
};

export default TrendingNovelTags;
