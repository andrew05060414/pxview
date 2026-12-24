import React, { useEffect } from 'react';
import { Platform, View } from 'react-native';
import { useTheme } from 'react-native-paper';
import { useHeaderHeight } from '@react-navigation/elements';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
// import AppDrawerNavigator from './AppDrawerNavigator';
import { useLocalization } from '../components/Localization';
import { TopFade, TopInsetProvider } from '../components/FloatingTop';
import GlassStackHeader from '../components/GlassStackHeader';
import { getThemedHeaderStyle } from '../styles';
import { SCREENS } from '../common/constants';
import HAS_LIQUID_GLASS from '../common/helpers/liquidGlass';

const AppTabNavigator = HAS_LIQUID_GLASS
  ? require('./AppGlassTabNavigator').default
  : require('./AppTabNavigator').default;

const Stack = createNativeStackNavigator();

// iOS draws an opaque strip behind its own header once a list reaches it, so
// these pages have the header of the app. Tabs draw the fade for both.
const renderTabsHeader = ({ back, options, route }) => (
  <GlassStackHeader back={back} options={options} route={route} />
);
const renderListHeader = (props) => (
  <>
    <TopFade />
    {renderTabsHeader(props)}
  </>
);

const HeaderInset = ({ children }) => (
  <TopInsetProvider value={useHeaderHeight()}>{children}</TopInsetProvider>
);

const renderGlassLayout = ({ options, children }) =>
  options.headerTransparent ? <HeaderInset>{children}</HeaderInset> : children;

// A screen is evaluated when it is opened for the first time, so that the start
// of the app does not wait for all of them.
const screens = {
  SearchFilterModal: () =>
    require('../screens/Shared/SearchFilterModal').default,
  SearchFilterPeriodDateModal: () =>
    require('../screens/Shared/SearchFilterPeriodDateModal').default,
  AddIllustComment: () => require('../screens/Shared/AddIllustComment').default,
  AddNovelComment: () => require('../screens/Shared/AddNovelComment').default,
  ReplyIllustComment: () =>
    require('../screens/Shared/ReplyIllustComment').default,
  ReplyNovelComment: () =>
    require('../screens/Shared/ReplyNovelComment').default,
  AccountSettings: () =>
    require('../screens/MyPage/AccountSettings/AccountSettings').default,
  Encyclopedia: () => require('../screens/Shared/Encyclopedia').default,
  Detail: () => require('../screens/Shared/Detail').default,
  NovelDetail: () => require('../screens/Shared/NovelDetail').default,
  UserDetail: () => require('../screens/Shared/UserDetail').default,
  IllustComments: () => require('../screens/Shared/IllustComments').default,
  NovelComments: () => require('../screens/Shared/NovelComments').default,
  NovelSeries: () => require('../screens/Shared/NovelSeries').default,
  NovelReader: () => require('../screens/Shared/NovelReader').default,
  UserIllusts: () => require('../screens/Shared/UserIllusts').default,
  UserMangas: () => require('../screens/Shared/UserMangas').default,
  UserNovels: () => require('../screens/Shared/UserNovels').default,
  UserBookmarkIllusts: () =>
    require('../screens/Shared/UserBookmarkIllusts').default,
  UserBookmarkNovels: () =>
    require('../screens/Shared/UserBookmarkNovels').default,
  UserFollowing: () =>
    require('../screens/MyPage/MyConnection/UserFollowing').default,
  UserMyPixiv: () =>
    require('../screens/MyPage/MyConnection/UserMyPixiv').default,
  RelatedIllusts: () => require('../screens/Shared/RelatedIllusts').default,
  SearchResultTabs: () => require('../screens/Shared/SearchResultTabs').default,
  RecommendedUsers: () => require('../screens/Shared/RecommendedUsers').default,
  ImagesViewer: () => require('../screens/Shared/ImagesViewer').default,
  Ranking: () => require('../screens/Ranking/Ranking').default,
  NovelRanking: () => require('../screens/Ranking/NovelRanking').default,
  MyWorks: () => require('../screens/MyPage/MyWorks').default,
  MyConnection: () =>
    require('../screens/MyPage/MyConnection/MyConnection').default,
  MyCollection: () =>
    require('../screens/MyPage/MyCollection/MyCollection').default,
  BrowsingHistory: () =>
    require('../screens/MyPage/BrowsingHistory/BrowsingHistory').default,
  Settings: () => require('../screens/MyPage/Settings').default,
  AdvanceAccountSettings: () =>
    require('../screens/MyPage/AccountSettings/AdvanceAccountSettings').default,
  ReadingSettings: () => require('../screens/MyPage/ReadingSettings').default,
  SaveImageSettings: () =>
    require('../screens/MyPage/SaveImageSettings').default,
  LikeButtonSettings: () =>
    require('../screens/MyPage/LikeButtonSettings').default,
  TrendingSearchSettings: () =>
    require('../screens/MyPage/TrendingSearchSettings').default,
  HighlightTagsSettings: () =>
    require('../screens/MyPage/HighlightTagsSettings').default,
  MuteSettings: () =>
    require('../screens/MyPage/MuteSettings/MuteSettings').default,
  MuteTagsSettings: () =>
    require('../screens/MyPage/MuteSettings/MuteTagsSettings').default,
  MuteUsersSettings: () =>
    require('../screens/MyPage/MuteSettings/MuteUsersSettings').default,
  Backup: () => require('../screens/MyPage/Backup').default,
  Feedback: () => require('../screens/MyPage/Feedback').default,
  PrivacyPolicy: () => require('../screens/MyPage/PrivacyPolicy').default,
  About: () => require('../screens/MyPage/About').default,
  AISettings: () => require('../screens/MyPage/AISettings').default,
  FollowingInsights: () =>
    require('../screens/MyPage/MyConnection/FollowingInsights').default,
  CollectionStats: () =>
    require('../screens/MyPage/MyCollection/CollectionStats').default,
};

// todo screenProps by context
const AppNavigator = ({ initialRouteName }) => {
  const theme = useTheme();
  const { i18n } = useLocalization();
  const headerStyle = getThemedHeaderStyle(theme);
  // Content that scrolls behind the header has to use TopInsetList or
  // TopInsetView.
  const tabsHeader = HAS_LIQUID_GLASS
    ? { headerTransparent: true, header: renderTabsHeader }
    : { headerStyle };
  const listHeader = HAS_LIQUID_GLASS
    ? { headerTransparent: true, header: renderListHeader }
    : { headerStyle };

  // Opening a work is the most likely next step and should not wait for the
  // evaluation of its page.
  useEffect(() => {
    const handles = [screens.Detail, screens.NovelDetail].map((load) =>
      requestIdleCallback(() => {
        load();
      }),
    );
    return () => handles.forEach((handle) => cancelIdleCallback(handle));
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.headerBackground }}>
      <Stack.Navigator
        initialRouteName={SCREENS.Main}
        screenLayout={HAS_LIQUID_GLASS ? renderGlassLayout : undefined}
        screenOptions={{
          headerTintColor: theme.colors.headerTint,
          headerShadowVisible: HAS_LIQUID_GLASS ? false : undefined,
          headerBackButtonDisplayMode: 'minimal',
          // On iOS it would end the back swipe at once, instead of letting the
          // page follow the finger.
          animation: Platform.OS === 'ios' ? 'default' : 'fade',
        }}
      >
        <Stack.Screen
          name={SCREENS.Main}
          // component={
          //   // config.navigation.tab
          //   //   ? createAppTabNavigator({ initialRouteName })
          //   //   : createAppDrawerNavigator({ initialRouteName })
          // }
          initialRouteName={initialRouteName}
          options={{
            headerShown: false,
          }}
        >
          {(props) => (
            // eslint-disable-next-line react/jsx-props-no-spreading
            <AppTabNavigator {...props} initialRouteName={initialRouteName} />
          )}
        </Stack.Screen>
        <Stack.Screen
          name={SCREENS.SearchFilterModal}
          getComponent={screens.SearchFilterModal}
          options={{
            title: i18n.searchDisplayOptions,
            headerStyle,
          }}
        />
        <Stack.Screen
          name={SCREENS.SearchFilterPeriodDateModal}
          getComponent={screens.SearchFilterPeriodDateModal}
          options={{
            title: i18n.searchPeriodSpecifyDate,
            headerStyle,
          }}
        />
        <Stack.Screen
          name={SCREENS.AddIllustComment}
          getComponent={screens.AddIllustComment}
          options={{
            title: i18n.commentAdd,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.AddNovelComment}
          getComponent={screens.AddNovelComment}
          options={{
            title: i18n.commentAdd,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.ReplyIllustComment}
          getComponent={screens.ReplyIllustComment}
          options={{
            title: i18n.commentAdd,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.ReplyNovelComment}
          getComponent={screens.ReplyNovelComment}
          options={{
            title: i18n.commentAdd,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.AccountSettingsModal}
          getComponent={screens.AccountSettings}
          options={{
            title: i18n.accountSettings,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.Encyclopedia}
          getComponent={screens.Encyclopedia}
          options={{
            headerStyle,
          }}
        />
        <Stack.Screen
          name={SCREENS.Detail}
          getComponent={screens.Detail}
          options={{
            headerShown: false,
          }}
        />
        <Stack.Screen
          name={SCREENS.NovelDetail}
          getComponent={screens.NovelDetail}
          options={{
            headerShown: false,
          }}
        />
        <Stack.Screen
          name={SCREENS.UserDetail}
          getComponent={screens.UserDetail}
          options={{
            headerShown: false,
          }}
        />
        <Stack.Screen
          name={SCREENS.ImagesViewer}
          getComponent={screens.ImagesViewer}
          options={{
            headerShown: false,
          }}
        />
        <Stack.Screen
          name={SCREENS.NovelReader}
          getComponent={screens.NovelReader}
          options={{
            headerShown: false,
          }}
        />
        <Stack.Screen
          name={SCREENS.IllustComments}
          getComponent={screens.IllustComments}
          options={{
            title: i18n.comments,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.NovelComments}
          getComponent={screens.NovelComments}
          options={{
            title: i18n.comments,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.NovelSeries}
          getComponent={screens.NovelSeries}
          options={{
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.RelatedIllusts}
          getComponent={screens.RelatedIllusts}
          options={{
            title: i18n.relatedWorks,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.UserIllusts}
          getComponent={screens.UserIllusts}
          options={{
            title: i18n.userIllusts,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.UserMangas}
          getComponent={screens.UserMangas}
          options={{
            title: i18n.userMangas,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.UserNovels}
          getComponent={screens.UserNovels}
          options={{
            title: i18n.userNovels,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.UserBookmarkIllusts}
          getComponent={screens.UserBookmarkIllusts}
          options={{
            title: i18n.collection,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.UserBookmarkNovels}
          getComponent={screens.UserBookmarkNovels}
          options={{
            title: i18n.collection,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.UserFollowing}
          getComponent={screens.UserFollowing}
          options={{
            title: i18n.following,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.UserMyPixiv}
          getComponent={screens.UserMyPixiv}
          options={{
            title: i18n.myPixiv,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.SearchResult}
          getComponent={screens.SearchResultTabs}
          options={{
            headerShown: false,
          }}
        />
        <Stack.Screen
          name={SCREENS.RecommendedUsers}
          getComponent={screens.RecommendedUsers}
          options={{
            title: i18n.recommendedUsers,
            ...listHeader,
          }}
        />
        {/* my page route */}
        <Stack.Screen
          name={SCREENS.MyConnection}
          getComponent={screens.MyConnection}
          options={{
            title: i18n.connection,
            ...tabsHeader,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name={SCREENS.MyCollection}
          getComponent={screens.MyCollection}
          options={{
            title: i18n.collection,
            ...tabsHeader,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name={SCREENS.MyWorks}
          getComponent={screens.MyWorks}
          options={{
            title: i18n.myWorks,
            ...tabsHeader,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name={SCREENS.BrowsingHistory}
          getComponent={screens.BrowsingHistory}
          options={{
            title: i18n.browsingHistory,
            ...tabsHeader,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name={SCREENS.Settings}
          getComponent={screens.Settings}
          options={{
            title: i18n.settings,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.AccountSettings}
          getComponent={screens.AccountSettings}
          options={{
            title: i18n.accountSettings,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.AdvanceAccountSettings}
          getComponent={screens.AdvanceAccountSettings}
          options={{
            title: null,
            headerStyle,
          }}
        />
        <Stack.Screen
          name={SCREENS.ReadingSettings}
          getComponent={screens.ReadingSettings}
          options={{
            title: i18n.readingSettings,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.SaveImageSettings}
          getComponent={screens.SaveImageSettings}
          options={{
            title: i18n.saveImageSettings,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.LikeButtonSettings}
          getComponent={screens.LikeButtonSettings}
          options={{
            title: i18n.likeButtonSettings,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.TrendingSearchSettings}
          getComponent={screens.TrendingSearchSettings}
          options={{
            title: i18n.trendingSearchSettings,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.HighlightTagsSettings}
          getComponent={screens.HighlightTagsSettings}
          options={{
            title: i18n.tagHighlightSettings,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.MuteSettings}
          getComponent={screens.MuteSettings}
          options={{
            title: i18n.muteSettings,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.MuteTagsSettings}
          getComponent={screens.MuteTagsSettings}
          options={{
            title: i18n.tagMuteSettings,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.MuteUsersSettings}
          getComponent={screens.MuteUsersSettings}
          options={{
            title: i18n.userMuteSettings,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.Backup}
          getComponent={screens.Backup}
          options={{
            title: i18n.backup,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.Feedback}
          getComponent={screens.Feedback}
          options={{
            title: i18n.feedback,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.PrivacyPolicy}
          getComponent={screens.PrivacyPolicy}
          options={{
            title: i18n.privacyPolicy,
            headerStyle,
          }}
        />
        <Stack.Screen
          name={SCREENS.About}
          getComponent={screens.About}
          options={{
            title: i18n.about,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.AISettings}
          getComponent={screens.AISettings}
          options={{
            title: i18n.aiSettingsTitle,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.FollowingInsights}
          getComponent={screens.FollowingInsights}
          options={{
            title: i18n.followingInsightsTitle,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.CollectionStats}
          getComponent={screens.CollectionStats}
          options={{
            title: i18n.collectionStatsTitle,
            ...listHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.NovelRanking}
          getComponent={screens.NovelRanking}
          options={{
            ...tabsHeader,
          }}
        />
        <Stack.Screen
          name={SCREENS.Ranking}
          getComponent={screens.Ranking}
          options={{
            ...tabsHeader,
          }}
        />
      </Stack.Navigator>
    </View>
  );
};

export default AppNavigator;
