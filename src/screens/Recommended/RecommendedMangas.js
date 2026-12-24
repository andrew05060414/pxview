import React, { useEffect, useRef } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigationState } from '@react-navigation/native';
import IllustList from '../../components/IllustList';
import {
  fetchRecommendedMangas,
  clearRecommendedMangas,
} from '../../common/actions/recommendedMangas';
import { getRecommendedMangasItems } from '../../common/selectors';
import useScrollToTop from '../../common/hooks/useScrollToTop';

const RecommendedMangas = (props) => {
  const { active } = props;
  const scrollableRef = useRef(null);
  const dummyRef = useRef(null);
  const dispatch = useDispatch();
  const recommendedMangas = useSelector((state) => state.recommendedMangas);
  const navigationStateKey = useNavigationState((state) => state.key);
  const items = useSelector(getRecommendedMangasItems);
  const listKey = `${navigationStateKey}-recommendedMangas`;

  // only apply scroll to top when current tab is active
  useScrollToTop(active ? scrollableRef : dummyRef);

  useEffect(() => {
    dispatch(clearRecommendedMangas());
    dispatch(fetchRecommendedMangas());
  }, [dispatch]);

  const loadMoreItems = () => {
    const { nextUrl, loading } = recommendedMangas;
    if (!loading && nextUrl) {
      dispatch(fetchRecommendedMangas(null, nextUrl));
    }
  };

  const handleOnRefresh = () => {
    dispatch(clearRecommendedMangas());
    dispatch(fetchRecommendedMangas(null, null, true));
  };

  return (
    <IllustList
      ref={scrollableRef}
      data={{ ...recommendedMangas, items }}
      listKey={listKey}
      loadMoreItems={loadMoreItems}
      onRefresh={handleOnRefresh}
    />
  );
};

export default RecommendedMangas;
