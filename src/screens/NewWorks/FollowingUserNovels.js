import React, { useRef, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigationState } from '@react-navigation/native';
import NovelList from '../../components/NovelList';
import {
  clearFollowingUserNovels,
  fetchFollowingUserNovels,
} from '../../common/actions/followingUserNovels';
import { getFollowingUserNovelsItems } from '../../common/selectors';
import usePrevious from '../../common/hooks/usePrevious';
import useScrollToTop from '../../common/hooks/useScrollToTop';

const FollowingUserNovels = (props) => {
  const { active, options, renderEmpty, renderHeader } = props;
  const scrollableRef = useRef(null);
  const dummyRef = useRef(null);
  const dispatch = useDispatch();
  const followingUserNovels = useSelector((state) => state.followingUserNovels);
  const navigationStateKey = useNavigationState((state) => state.key);
  const prevOptions = usePrevious(options);
  const items = useSelector(getFollowingUserNovelsItems);
  const listKey = `${navigationStateKey}-followingUserNovels`;

  // only apply scroll to top when current tab is active
  useScrollToTop(active ? scrollableRef : dummyRef);

  useEffect(() => {
    // A refresh resets `loaded` too, but has already sent its request.
    if (
      (!followingUserNovels.loaded && !followingUserNovels.loading) ||
      (prevOptions !== undefined && prevOptions !== options)
    ) {
      dispatch(clearFollowingUserNovels());
      dispatch(fetchFollowingUserNovels(options));
    }
    // Not on `loading`: a failed request must not send itself again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, followingUserNovels.loaded, options, prevOptions]);

  // useEffect(() => {

  // }, [dispatch, options, prevOptions])

  const loadMoreItems = () => {
    if (!followingUserNovels.loading && followingUserNovels.nextUrl) {
      dispatch(fetchFollowingUserNovels(options, followingUserNovels.nextUrl));
    }
  };

  const handleOnRefresh = () => {
    dispatch(clearFollowingUserNovels());
    dispatch(fetchFollowingUserNovels(options, null, true));
  };

  return (
    <NovelList
      ref={scrollableRef}
      data={{ ...followingUserNovels, items }}
      listKey={listKey}
      loadMoreItems={loadMoreItems}
      onRefresh={handleOnRefresh}
      renderEmpty={renderEmpty}
      renderHeader={renderHeader}
      onEndReachedThreshold={0.3}
    />
  );
};

export default FollowingUserNovels;
