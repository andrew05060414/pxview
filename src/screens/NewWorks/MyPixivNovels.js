import React, { useRef, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigationState } from '@react-navigation/native';
import NovelList from '../../components/NovelList';
import {
  clearMyPixivNovels,
  fetchMyPixivNovels,
} from '../../common/actions/myPixivNovels';
import { getMyPixivNovelsItems } from '../../common/selectors';
import useScrollToTop from '../../common/hooks/useScrollToTop';

const MyPixivNovels = (props) => {
  const { active, renderHeader } = props;
  const scrollableRef = useRef(null);
  const dummyRef = useRef(null);
  const dispatch = useDispatch();
  const myPixivNovels = useSelector((state) => state.myPixivNovels);
  const navigationStateKey = useNavigationState((state) => state.key);
  const items = useSelector(getMyPixivNovelsItems);
  const listKey = `${navigationStateKey}-myPixivNovels`;

  // only apply scroll to top when current tab is active
  useScrollToTop(active ? scrollableRef : dummyRef);

  useEffect(() => {
    // A refresh resets `loaded` too, but has already sent its request.
    if (!myPixivNovels.loaded && !myPixivNovels.loading) {
      dispatch(clearMyPixivNovels());
      dispatch(fetchMyPixivNovels());
    }
    // Not on `loading`: a failed request must not send itself again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, myPixivNovels.loaded]);

  const loadMoreItems = () => {
    if (!myPixivNovels.loading && myPixivNovels.nextUrl) {
      dispatch(fetchMyPixivNovels(myPixivNovels.nextUrl));
    }
  };

  const handleOnRefresh = () => {
    dispatch(clearMyPixivNovels());
    dispatch(fetchMyPixivNovels(null, true));
  };

  return (
    <NovelList
      ref={scrollableRef}
      data={{ ...myPixivNovels, items }}
      listKey={listKey}
      loadMoreItems={loadMoreItems}
      onRefresh={handleOnRefresh}
      renderHeader={renderHeader}
      onEndReachedThreshold={0.3}
    />
  );
};

export default MyPixivNovels;
