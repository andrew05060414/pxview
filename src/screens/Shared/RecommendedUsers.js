import React, { useRef, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useScrollToTop } from '@react-navigation/native';
import UserList from '../../components/UserList';
import {
  clearRecommendedUsers,
  fetchRecommendedUsers,
} from '../../common/actions/recommendedUsers';
import { getRecommendedUsersItems } from '../../common/selectors';

const RecommendedUsers = () => {
  const ref = useRef();
  const dispatch = useDispatch();
  const allState = useSelector((state) => state);
  const recommendedUsers = useSelector((state) => state.recommendedUsers);
  const items = getRecommendedUsersItems(allState);
  useScrollToTop(ref);

  useEffect(() => {
    // A refresh resets `loaded` too, but has already sent its request.
    if (!recommendedUsers.loaded && !recommendedUsers.loading) {
      dispatch(clearRecommendedUsers());
      dispatch(fetchRecommendedUsers());
    }
    // Not on `loading`: a failed request must not send itself again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, recommendedUsers.loaded]);

  const loadMoreItems = () => {
    if (!recommendedUsers.loading && recommendedUsers.nextUrl) {
      dispatch(fetchRecommendedUsers(null, recommendedUsers.nextUrl));
    }
  };

  const handleOnRefresh = () => {
    dispatch(clearRecommendedUsers());
    dispatch(fetchRecommendedUsers(null, null, true));
  };

  return (
    <UserList
      ref={ref}
      userList={{ ...recommendedUsers, items }}
      loadMoreItems={loadMoreItems}
      onRefresh={handleOnRefresh}
    />
  );
};

export default RecommendedUsers;
