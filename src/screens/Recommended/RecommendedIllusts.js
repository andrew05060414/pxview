import React, { useContext, useEffect, useRef } from 'react';
import { BottomTabBarHeightContext } from '@react-navigation/bottom-tabs';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigationState } from '@react-navigation/native';
import IllustList from '../../components/IllustList';
import {
  fetchRecommendedIllusts,
  clearRecommendedIllusts,
} from '../../common/actions/recommendedIllusts';
import { getRecommendedIllustsItems } from '../../common/selectors';
import useScrollToTop from '../../common/hooks/useScrollToTop';
import HAS_LIQUID_GLASS from '../../common/helpers/liquidGlass';
import { useExpHomeEndProbe } from '../../common/helpers/expHomeEndProbe';

const RecommendedIllusts = (props) => {
  const { active } = props;
  const scrollableRef = useRef(null);
  const dummyRef = useRef(null);
  const dispatch = useDispatch();
  const recommendedIllusts = useSelector((state) => state.recommendedIllusts);
  const navigationStateKey = useNavigationState((state) => state.key);
  const items = useSelector(getRecommendedIllustsItems);
  const listKey = `${navigationStateKey}-recommendedIllusts`;
  const probeToken = useExpHomeEndProbe();
  const insets = useContext(SafeAreaInsetsContext);
  const tabBarHeight = useContext(BottomTabBarHeightContext);
  // For native glass, independently read the tab's physical unsafe area.
  // The ordinary tab bar already takes its own space in the viewport.
  const expHomeEndProbe = active && probeToken
    ? {
        token: probeToken,
        glass: HAS_LIQUID_GLASS,
        safeBottom:
          HAS_LIQUID_GLASS || tabBarHeight === undefined ? insets?.bottom : 0,
      }
    : null;

  // only apply scroll to top when current tab is active
  useScrollToTop(active ? scrollableRef : dummyRef);

  useEffect(() => {
    dispatch(clearRecommendedIllusts());
    dispatch(fetchRecommendedIllusts());
  }, [dispatch]);

  const loadMoreItems = () => {
    const { nextUrl, loading } = recommendedIllusts;
    if (!loading && nextUrl) {
      dispatch(fetchRecommendedIllusts(null, nextUrl));
    }
  };

  const handleOnRefresh = () => {
    dispatch(clearRecommendedIllusts());
    dispatch(fetchRecommendedIllusts(null, null, true));
  };

  return (
    <IllustList
      ref={scrollableRef}
      data={{ ...recommendedIllusts, items }}
      listKey={listKey}
      loadMoreItems={loadMoreItems}
      onRefresh={handleOnRefresh}
      expHomeEndProbe={expHomeEndProbe}
    />
  );
};

export default RecommendedIllusts;
