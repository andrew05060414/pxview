import { SCREENS } from '../common/constants';

// A tab is evaluated when it is opened for the first time. The start tab is a
// setting of the user, so it cannot be a fixed import.
const tabs = [
  {
    name: SCREENS.Recommended,
    getComponent: () => require('../screens/Recommended/Recommended').default,
    label: 'recommended',
    icon: 'thumbs-up',
    sfSymbol: 'hand.thumbsup.fill',
  },
  {
    name: SCREENS.RankingPreview,
    getComponent: () => require('../screens/Ranking/RankingPreview').default,
    label: 'ranking',
    icon: 'trophy',
    sfSymbol: 'trophy.fill',
  },
  {
    name: SCREENS.Trending,
    getComponent: () => require('../screens/Trending/Trending').default,
    label: 'search',
    icon: 'search',
    sfSymbol: 'magnifyingglass',
  },
  {
    name: SCREENS.NewWorks,
    getComponent: () => require('../screens/NewWorks/NewWorks').default,
    label: 'newest',
    icon: 'fiber-new',
    iconType: 'material',
    sfSymbol: 'sparkles',
  },
  {
    name: SCREENS.MyPageTab,
    getComponent: () => require('../screens/MyPage/MyPage').default,
    label: 'myPage',
    icon: 'user',
    sfSymbol: 'person.fill',
  },
];

export default tabs;
