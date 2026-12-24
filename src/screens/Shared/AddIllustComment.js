import React, { Component } from 'react';
import { StyleSheet, Keyboard } from 'react-native';
import { connect } from 'react-redux';
import { TextInput } from 'react-native-paper';
import OverlaySpinner from 'react-native-loading-spinner-overlay';
import { CommonActions } from '@react-navigation/native';
import { connectLocalization } from '../../components/Localization';
import { Card, GroupedPage } from '../../components/GroupedList';
import HeaderSubmitButton from '../../components/HeaderSubmitButton';
import * as addIllustCommentActionCreators from '../../common/actions/addIllustComment';

const styles = StyleSheet.create({
  textInput: {
    minHeight: 160,
    backgroundColor: 'transparent',
    textAlignVertical: 'top',
  },
});

class AddIllustComment extends Component {
  constructor(props) {
    super(props);
    this.state = {
      comment: '',
    };
  }

  componentDidMount() {
    this.setHeaderRight();
  }

  componentDidUpdate(prevProps) {
    const { result, navigation, route } = this.props;
    const { result: prevResult } = prevProps;
    if (result !== prevResult && result.success) {
      const { navigateFrom, illustId } = route.params;
      navigation.dispatch(
        CommonActions.navigate(
          navigateFrom.name,
          {
            reload: true,
            fromId: illustId,
          },
          {
            merge: true,
            pop: true,
          },
        ),
      );
    }
  }

  setHeaderRight = () => {
    const {
      navigation: { setOptions },
    } = this.props;
    const { comment } = this.state;
    setOptions({
      headerRight: () => (
        <HeaderSubmitButton
          onPress={this.handleOnSubmitComment}
          disabled={!comment}
        />
      ),
    });
  };

  handleOnChangeComment = (text) => {
    this.setState(
      {
        comment: text,
      },
      () => {
        this.setHeaderRight();
      },
    );
  };

  handleOnSubmitComment = () => {
    const { addIllustComment, route } = this.props;
    const { illustId } = route.params;
    const { comment } = this.state;
    Keyboard.dismiss();
    addIllustComment(illustId, comment);
  };

  render() {
    const {
      i18n,
      result: { loading },
    } = this.props;
    const { comment } = this.state;
    return (
      <>
        <GroupedPage
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
        >
          <Card>
            <TextInput
              multiline
              autoFocus
              maxLength={140}
              placeholder={i18n.commentInput}
              underlineColor="transparent"
              activeUnderlineColor="transparent"
              underlineColorAndroid="transparent"
              style={styles.textInput}
              onChangeText={this.handleOnChangeComment}
              value={comment}
            />
          </Card>
        </GroupedPage>
        <OverlaySpinner visible={loading} />
      </>
    );
  }
}

export default connectLocalization(
  connect(
    (state) => ({
      result: state.addIllustComment,
    }),
    addIllustCommentActionCreators,
  )(AddIllustComment),
);
