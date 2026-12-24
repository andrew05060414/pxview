import React, { useRef, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigationState } from '@react-navigation/native';
import IllustList from '../../components/IllustList';
import {
  clearMyPixivIllusts,
  fetchMyPixivIllusts,
} from '../../common/actions/myPixivIllusts';
import { getMyPixivIllustsItems } from '../../common/selectors';
import useScrollToTop from '../../common/hooks/useScrollToTop';

const MyPixivIllusts = (props) => {
  const { active, renderHeader } = props;
  const scrollableRef = useRef(null);
  const dummyRef = useRef(null);
  const dispatch = useDispatch();
  const myPixivIllusts = useSelector((state) => state.myPixivIllusts);
  const navigationStateKey = useNavigationState((state) => state.key);
  const items = useSelector(getMyPixivIllustsItems);
  const listKey = `${navigationStateKey}-myPixivIllusts`;

  // only apply scroll to top when current tab is active
  useScrollToTop(active ? scrollableRef : dummyRef);

  useEffect(() => {
    // A refresh resets `loaded` too, but has already sent its request.
    if (!myPixivIllusts.loaded && !myPixivIllusts.loading) {
      dispatch(clearMyPixivIllusts());
      dispatch(fetchMyPixivIllusts());
    }
    // Not on `loading`: a failed request must not send itself again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, myPixivIllusts.loaded]);

  const loadMoreItems = () => {
    if (!myPixivIllusts.loading && myPixivIllusts.nextUrl) {
      dispatch(fetchMyPixivIllusts(myPixivIllusts.nextUrl));
    }
  };

  const handleOnRefresh = () => {
    dispatch(clearMyPixivIllusts());
    dispatch(fetchMyPixivIllusts(null, true));
  };

  return (
    <IllustList
      ref={scrollableRef}
      data={{ ...myPixivIllusts, items }}
      listKey={listKey}
      loadMoreItems={loadMoreItems}
      onRefresh={handleOnRefresh}
      renderHeader={renderHeader}
      onEndReachedThreshold={0.3}
    />
  );
};

export default MyPixivIllusts;
