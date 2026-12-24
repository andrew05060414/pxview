import React, { useRef, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import UserList from '../../components/UserList';
import {
  clearRecommendedUsers,
  fetchRecommendedUsers,
} from '../../common/actions/recommendedUsers';
import SimpleUserList from '../../components/SimpleUserList';
import SearchHistory from '../../components/SearchHistory';
import { TopInsetView } from '../../components/FloatingTop';
import { globalStyles } from '../../styles';
import { getRecommendedUsersItems } from '../../common/selectors';
import useScrollToTop from '../../common/hooks/useScrollToTop';

const TrendingRecommendedUsers = ({ onPressSearchHistoryItem, active = true }) => {
  const ref = useRef();
  const inactiveRef = useRef(null);
  const dispatch = useDispatch();
  const recommendedUsers = useSelector((state) => state.recommendedUsers);
  const { isShowRecommendedUser, isShowRecommendedUserWork } = useSelector(
    (state) => state.trendingSearchSettings,
  );
  const items = useSelector(getRecommendedUsersItems);
  useScrollToTop(active ? ref : inactiveRef);

  useEffect(() => {
    // A refresh resets `loaded` too, but has already sent its request.
    if (active && !recommendedUsers.loaded && !recommendedUsers.loading) {
      dispatch(clearRecommendedUsers());
      dispatch(fetchRecommendedUsers());
    }
    // Not on `loading`: a failed request must not send itself again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, active, recommendedUsers.loaded]);

  const loadMoreItems = () => {
    if (!recommendedUsers.loading && recommendedUsers.nextUrl) {
      dispatch(fetchRecommendedUsers(null, recommendedUsers.nextUrl));
    }
  };

  const handleOnRefresh = () => {
    dispatch(clearRecommendedUsers());
    dispatch(fetchRecommendedUsers(null, null, true));
  };

  if (!isShowRecommendedUser) {
    return (
      <TopInsetView style={globalStyles.container}>
        <SearchHistory onPressItem={onPressSearchHistoryItem} />
      </TopInsetView>
    );
  }

  if (isShowRecommendedUserWork) {
    return (
      <UserList
        ref={ref}
        userList={{ ...recommendedUsers, items }}
        loadMoreItems={active ? loadMoreItems : undefined}
        onRefresh={handleOnRefresh}
      />
    );
  }
  return (
    <SimpleUserList
      ref={ref}
      data={{ ...recommendedUsers, items }}
      loadMoreItems={active ? loadMoreItems : undefined}
      onRefresh={handleOnRefresh}
    />
  );
};

export default TrendingRecommendedUsers;
