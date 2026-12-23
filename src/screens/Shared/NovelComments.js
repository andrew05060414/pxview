import React, { Component } from 'react';
import {
  View,
  SafeAreaView,
  StyleSheet,
  } from 'react-native';
import { connect } from 'react-redux';
import Icon from 'react-native-vector-icons/FontAwesome';
import { FAB } from 'react-native-paper';
import OverlaySpinner from 'react-native-loading-spinner-overlay';
import NovelCommentReplies from '../../containers/NovelCommentReplies';
import enhancePostComment from '../../components/HOC/enhancePostComment';
import CommentList from '../../components/CommentList';
import ViewMoreButton from '../../components/ViewMoreButton';
import Loader from '../../components/Loader';
import * as novelCommentsActionCreators from '../../common/actions/novelComments';
import { makeGetNovelCommentsItems } from '../../common/selectors';
import { globalStyles } from '../../styles';
import { SCREENS } from '../../common/constants';

const styles = StyleSheet.create({
  viewMoreButtonContainer: {
    marginTop: 10,
  },
  fab: {
    position: 'absolute',
    right: 30,
    bottom: 30,
    backgroundColor: '#fff',
  },
});

class NovelComments extends Component {
  componentDidMount() {
    const {
      fetchNovelComments,
      clearNovelComments,
      novelComments,
      novelId,
    } = this.props;
    if (!novelComments || !novelComments.items) {
      clearNovelComments(novelId);
      fetchNovelComments(novelId);
    }
  }

  componentDidUpdate(prevProps) {
    const {
      route,
      navigation: { setParams },
      novelId,
    } = this.props;
    const { route: prevRoute } = prevProps;
    if (
      route.params?.reload &&
      !prevRoute.params?.reload &&
      route.params?.fromId === novelId
    ) {
      this.handleOnSubmitComment();
      setParams({
        reload: false,
        fromId: null,
      });
    }
  }

  loadMoreItems = () => {
    const { fetchNovelComments, novelComments, novelId } = this.props;
    if (novelComments && !novelComments.loading && novelComments.nextUrl) {
      fetchNovelComments(novelId, null, novelComments.nextUrl);
    }
  };

  handleOnRefresh = () => {
    const { fetchNovelComments, clearNovelComments, novelId } = this.props;
    clearNovelComments(novelId);
    fetchNovelComments(novelId, null, null, true);
  };

  handleOnPressViewMoreComments = () => {
    const {
      novelId,
      authorId,
      navigation: { push },
    } = this.props;
    push(SCREENS.NovelComments, {
      novelId,
      authorId,
    });
  };

  handleOnPressCommentButton = () => {
    const {
      checkIfUserEligibleToPostComment,
      novelId,
      navigation: { navigate },
      route,
    } = this.props;
    const isEligible = checkIfUserEligibleToPostComment();
    if (isEligible) {
      navigate(SCREENS.AddNovelComment, {
        novelId,
        navigateFrom: {
          name: route.name,
          key: route.key,
        },
      });
    }
  };

  handleOnPressReplyCommentButton = (commentItem) => {
    const {
      checkIfUserEligibleToPostComment,
      novelId,
      authorId,
      navigation: { navigate },
      route,
    } = this.props;
    const isEligible = checkIfUserEligibleToPostComment();
    if (isEligible) {
      navigate(SCREENS.ReplyNovelComment, {
        novelId,
        authorId,
        commentItem,
        navigateFrom: {
          name: route.name,
          key: route.key,
        },
      });
    }
  };

  handleOnSubmitComment = () => {
    const { novelId, fetchNovelComments, clearNovelComments } = this.props;
    clearNovelComments(novelId);
    fetchNovelComments(novelId);
  };

  renderCommentReplies = (commentId) => {
    const { novelId, authorId, navigation, route } = this.props;
    return (
      <NovelCommentReplies
        commentId={commentId}
        novelId={novelId}
        authorId={authorId}
        navigation={navigation}
        route={route}
      />
    );
  };

  renderCommentButtonIcon = () => {
    return <Icon name="pencil" size={24} color="#737373" />;
  };

  render() {
    const {
      authorId,
      novelComments,
      items,
      verificationEmail,
      user,
      navigation,
      isFeatureInDetailPage,
      isDetailPageReady,
      maxItems,
    } = this.props;
    return (
      <SafeAreaView style={globalStyles.container}>
        {isFeatureInDetailPage && !isDetailPageReady && <Loader />}
        {(!isFeatureInDetailPage || isDetailPageReady) && (
          <CommentList
            authorId={authorId}
            data={{ ...novelComments, items }}
            loadMoreItems={!isFeatureInDetailPage ? this.loadMoreItems : null}
            onRefresh={!isFeatureInDetailPage ? this.handleOnRefresh : null}
            onRetry={this.handleOnRefresh}
            maxItems={isFeatureInDetailPage && maxItems}
            navigation={navigation}
            user={user}
            renderCommentReplies={this.renderCommentReplies}
            onPressReplyCommentButton={this.handleOnPressReplyCommentButton}
          />
        )}
        {isFeatureInDetailPage && isDetailPageReady && (
          <View style={styles.viewMoreButtonContainer}>
            <ViewMoreButton onPress={this.handleOnPressViewMoreComments} />
          </View>
        )}
        {!isFeatureInDetailPage && (
          <FAB
            style={styles.fab}
            icon={this.renderCommentButtonIcon}
            onPress={this.handleOnPressCommentButton}
          />
        )}
        <OverlaySpinner visible={verificationEmail.loading} />
      </SafeAreaView>
    );
  }
}

export default enhancePostComment(
  connect(() => {
    const getNovelCommentsItems = makeGetNovelCommentsItems();
    return (state, props) => {
      const { novelComments } = state;
      const novelId = props.novelId || props.route.params.novelId;
      const authorId = props.authorId || props.route.params.authorId;
      return {
        novelComments: novelComments[novelId],
        items: getNovelCommentsItems(state, props),
        novelId,
        authorId,
      };
    };
  }, novelCommentsActionCreators)(NovelComments),
);
