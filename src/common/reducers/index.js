import { combineReducers } from 'redux';
import { reducer as network } from 'react-native-offline';
import { AUTH_LOGIN, AUTH_LOGOUT, READING_PROGRESS } from '../constants/actionTypes';
import entities, {
  clearFlags,
  resetFlagSync,
  withSavedFlags,
} from './entities';
import bookmarkLibrary from './bookmarkLibrary';
import followingInsights from './followingInsights';
import aiSettings from './aiSettings';
import classifications from './classifications';
import bookmarkRules from './bookmarkRules';
import walkthroughIllusts from './walkthroughIllusts';
import recommendedIllusts from './recommendedIllusts';
import recommendedMangas from './recommendedMangas';
import recommendedNovels from './recommendedNovels';
import relatedIllusts from './relatedIllusts';
import trendingIllustTags from './trendingIllustTags';
import trendingNovelTags from './trendingNovelTags';
import recommendedUsers from './recommendedUsers';
import illustDetail from './illustDetail';
import novelDetail from './novelDetail';
import illustComments from './illustComments';
import novelComments from './novelComments';
import illustCommentReplies from './illustCommentReplies';
import novelCommentReplies from './novelCommentReplies';
import novelSeries from './novelSeries';
import novelText from './novelText';
import searchAutoComplete from './searchAutoComplete';
import searchIllusts from './searchIllusts';
import searchNovels from './searchNovels';
import searchUsers from './searchUsers';
import searchUsersAutoComplete from './searchUsersAutoComplete';
import searchIllustsBookmarkRanges from './searchIllustsBookmarkRanges';
import searchNovelsBookmarkRanges from './searchNovelsBookmarkRanges';
import searchHistory from './searchHistory';
import userDetail from './userDetail';
import userIllusts from './userIllusts';
import userMangas from './userMangas';
import userNovels from './userNovels';
import userBookmarkIllusts from './userBookmarkIllusts';
import myPrivateBookmarkIllusts from './myPrivateBookmarkIllusts';
import myPrivateBookmarkNovels from './myPrivateBookmarkNovels';
import userBookmarkNovels from './userBookmarkNovels';
import userFollowing from './userFollowing';
import userFollowers from './userFollowers';
import userMyPixiv from './userMyPixiv';
import bookmarkIllustTags from './bookmarkIllustTags';
import bookmarkNovelTags from './bookmarkNovelTags';
import ranking from './ranking';
import followingUserIllusts from './followingUserIllusts';
import followingUserNovels from './followingUserNovels';
import newIllusts from './newIllusts';
import newMangas from './newMangas';
import newNovels from './newNovels';
import myPixivIllusts from './myPixivIllusts';
import myPixivNovels from './myPixivNovels';
import bookmarkIllust from './bookmarkIllust';
import illustBookmarkDetail from './illustBookmarkDetail';
import bookmarkNovel from './bookmarkNovel';
import novelBookmarkDetail from './novelBookmarkDetail';
import userFollowDetail from './userFollowDetail';
import addIllustComment from './addIllustComment';
import addNovelComment from './addNovelComment';
import ugoiraMeta from './ugoiraMeta';
import browsingHistoryIllusts from './browsingHistoryIllusts';
import browsingHistoryNovels from './browsingHistoryNovels';
import highlightTags from './highlightTags';
import muteSettings from './muteSettings';
import muteTags from './muteTags';
import muteUsers from './muteUsers';
import auth from './auth';
import myAccountState from './myAccountState';
import editAccount from './editAccount';
import verificationEmail from './verificationEmail';
import modal from './modal';
import saveImageSettings from './saveImageSettings';
import initialScreenSettings from './initialScreenSettings';
import novelSettings from './novelSettings';
import novelRankingSettings from './novelRankingSettings';
import likeButtonSettings from './likeButtonSettings';
import readingSettings from './readingSettings';
import trendingSearchSettings from './trendingSearchSettings';
import i18n from './i18n';
import theme from './theme';
import readingProgress from './readingProgress';
import readingProgressInfo from './readingProgressInfo';
import { limitBookHistory, validBookId } from '../helpers/bookProgress';
import error from './error';

// What Pixiv returned for the signed-in account, and the state of its running
// requests: feeds, follows and bookmarks, and lists and details that depend on
// its bookmark state and viewing settings. Also the open dialog, which would
// stay on top of the login screen. None of it is persisted.
const accountReducers = {
  recommendedIllusts,
  recommendedMangas,
  recommendedNovels,
  relatedIllusts,
  trendingIllustTags,
  trendingNovelTags,
  recommendedUsers,
  illustDetail,
  novelDetail,
  illustComments,
  novelComments,
  illustCommentReplies,
  novelCommentReplies,
  novelSeries,
  novelText,
  ranking,
  searchIllusts,
  searchNovels,
  searchAutoComplete,
  searchUsers,
  searchUsersAutoComplete,
  searchIllustsBookmarkRanges,
  searchNovelsBookmarkRanges,
  userDetail,
  userIllusts,
  userMangas,
  userNovels,
  userBookmarkIllusts,
  myPrivateBookmarkIllusts,
  userBookmarkNovels,
  myPrivateBookmarkNovels,
  userFollowing,
  userFollowers,
  userFollowDetail,
  userMyPixiv,
  followingUserIllusts,
  followingUserNovels,
  newIllusts,
  newMangas,
  newNovels,
  myPixivIllusts,
  myPixivNovels,
  bookmarkIllustTags,
  bookmarkNovelTags,
  bookmarkIllust,
  illustBookmarkDetail,
  bookmarkNovel,
  novelBookmarkDetail,
  addIllustComment,
  addNovelComment,
  ugoiraMeta,
  myAccountState,
  editAccount,
  verificationEmail,
  modal,
};

const combinedReducer = combineReducers({
  error,
  entities,
  walkthroughIllusts,
  ...accountReducers,
  searchHistory,
  browsingHistoryIllusts,
  browsingHistoryNovels,
  highlightTags,
  muteSettings,
  muteTags,
  muteUsers,
  auth,
  saveImageSettings,
  initialScreenSettings,
  novelSettings,
  novelRankingSettings,
  likeButtonSettings,
  readingSettings,
  trendingSearchSettings,
  readingProgress,
  readingProgressInfo,
  i18n,
  theme,
  network,
  bookmarkLibrary,
  followingInsights,
  aiSettings,
  classifications,
  bookmarkRules,
});

const isAccountChange = (state, { type, payload }) =>
  type === AUTH_LOGOUT.SUCCESS ||
  (type === AUTH_LOGIN.SUCCESS && payload.user.id !== state.auth?.user?.id);

// The likes and follows of loaded works outlive a logout, as an expired session
// ends in one too and the history stays: the same user gets them back.
const isOtherUser = ({ auth }, { type, payload }) =>
  type === AUTH_LOGIN.SUCCESS &&
  payload.user.id !== (auth?.user?.id ?? auth?.lastUserId);

export default function rootReducer(state, action) {
  if (action.type === READING_PROGRESS.SET || action.type === READING_PROGRESS.EDIT) {
    // The reader captures this generation when it opens. A suspended reader
    // or a delayed native ACK cannot recreate rows after an explicit clear.
    if (state && (!validBookId(action.payload?.novelId) ||
        (action.meta?.generation !== undefined &&
          action.meta.generation !== (state.readingProgressInfo?.generation ?? 0)))) {
      return state;
    }
    return limitBookHistory(combinedReducer(state, action), action.payload.novelId);
  }
  if (
    state &&
    action.meta?.entityRequest &&
    action.meta.entityRequest.epoch !== (state.entities?.flagSync?.epoch ?? 0)
  ) {
    // Old account work must not repopulate account-specific list slices either.
    return state;
  }
  if (!state || !isAccountChange(state, action)) {
    return combinedReducer(state, action);
  }
  // Without its state, a reducer starts again from its initial state.
  const deviceState = { ...state };
  Object.keys(accountReducers).forEach((slice) => {
    delete deviceState[slice];
  });
  if (isOtherUser(state, action)) {
    deviceState.entities = clearFlags(state.entities);
  } else if (action.type === AUTH_LOGIN.SUCCESS) {
    deviceState.entities = resetFlagSync(withSavedFlags(state.entities));
  }
  return combinedReducer(deviceState, action);
}
