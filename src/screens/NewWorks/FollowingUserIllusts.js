import React, { useRef, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigationState } from '@react-navigation/native';
import IllustList from '../../components/IllustList';
import {
  clearFollowingUserIllusts,
  fetchFollowingUserIllusts,
} from '../../common/actions/followingUserIllusts';
import { getFollowingUserIllustsItems } from '../../common/selectors';
import usePrevious from '../../common/hooks/usePrevious';
import useScrollToTop from '../../common/hooks/useScrollToTop';

const FollowingUserIllusts = (props) => {
  const { active, options, renderEmpty, renderHeader } = props;
  const scrollableRef = useRef(null);
  const dummyRef = useRef(null);
  const dispatch = useDispatch();
  const followingUserIllusts = useSelector(
    (state) => state.followingUserIllusts,
  );
  const navigationStateKey = useNavigationState((state) => state.key);
  const prevOptions = usePrevious(options);
  const items = useSelector(getFollowingUserIllustsItems);
  const listKey = `${navigationStateKey}-followingUserIllusts`;

  // only apply scroll to top when current tab is active
  useScrollToTop(active ? scrollableRef : dummyRef);

  useEffect(() => {
    // A refresh resets `loaded` too, but has already sent its request.
    if (
      (!followingUserIllusts.loaded && !followingUserIllusts.loading) ||
      (prevOptions !== undefined && prevOptions !== options)
    ) {
      dispatch(clearFollowingUserIllusts());
      dispatch(fetchFollowingUserIllusts(options));
    }
    // Not on `loading`: a failed request must not send itself again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, followingUserIllusts.loaded, options, prevOptions]);

  const loadMoreItems = () => {
    if (!followingUserIllusts.loading && followingUserIllusts.nextUrl) {
      dispatch(
        fetchFollowingUserIllusts(options, followingUserIllusts.nextUrl),
      );
    }
  };

  const handleOnRefresh = () => {
    dispatch(clearFollowingUserIllusts());
    dispatch(fetchFollowingUserIllusts(options, null, true));
  };

  return (
    <IllustList
      ref={scrollableRef}
      data={{ ...followingUserIllusts, items }}
      listKey={listKey}
      loadMoreItems={loadMoreItems}
      onRefresh={handleOnRefresh}
      renderEmpty={renderEmpty}
      renderHeader={renderHeader}
      onEndReachedThreshold={0.3}
    />
  );
};

export default FollowingUserIllusts;
