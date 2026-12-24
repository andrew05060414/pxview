import React, { useRef, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import TagList from '../../components/TagList';
import SimpleTagList from '../../components/SimpleTagList';
import SearchHistory from '../../components/SearchHistory';
import { TopInsetView } from '../../components/FloatingTop';
import { globalStyles } from '../../styles';
import {
  clearTrendingIllustTags,
  fetchTrendingIllustTags,
} from '../../common/actions/trendingIllustTags';
import { getTrendingIllustTagsItems } from '../../common/selectors';
import { SEARCH_TYPES } from '../../common/constants';
import useScrollToTop from '../../common/hooks/useScrollToTop';

const TrendingIllustTags = ({ onPressSearchHistoryItem, active = true }) => {
  const ref = useRef();
  const inactiveRef = useRef(null);
  const dispatch = useDispatch();
  const trendingIllustTags = useSelector((state) => state.trendingIllustTags);
  const { isShowIllustImage, isShowTrendingIllustTag } = useSelector(
    (state) => state.trendingSearchSettings,
  );
  const items = useSelector(getTrendingIllustTagsItems);
  useScrollToTop(active ? ref : inactiveRef);

  useEffect(() => {
    // A refresh resets `loaded` too, but has already sent its request.
    if (active && !trendingIllustTags.loaded && !trendingIllustTags.loading) {
      dispatch(clearTrendingIllustTags());
      dispatch(fetchTrendingIllustTags());
    }
    // Not on `loading`: a failed request must not send itself again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, active, trendingIllustTags.loaded]);

  const handleOnRefresh = () => {
    dispatch(clearTrendingIllustTags());
    dispatch(fetchTrendingIllustTags(null, true));
  };

  if (!isShowTrendingIllustTag) {
    return (
      <TopInsetView style={globalStyles.container}>
        <SearchHistory onPressItem={onPressSearchHistoryItem} />
      </TopInsetView>
    );
  }
  const Comp = isShowIllustImage ? TagList : SimpleTagList;
  return (
    <Comp
      ref={ref}
      data={{ ...trendingIllustTags, items }}
      onRefresh={handleOnRefresh}
      searchType={SEARCH_TYPES.ILLUST}
    />
  );
};

export default TrendingIllustTags;
