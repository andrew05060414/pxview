import React, { Component } from 'react';
import { connect } from 'react-redux';
import { Switch } from 'react-native-paper';
import { connectLocalization } from '../../../components/Localization';
import PXListItem from '../../../components/PXListItem';
import {
  GroupedPage,
  ListGroup,
  rowChevron,
} from '../../../components/GroupedList';
import { SCREENS } from '../../../common/constants';
import * as muteSettingsActionCreators from '../../../common/actions/muteSettings';

class MuteSettings extends Component {
  handleOnSwitchIsHideMute = () => {
    const { setSettings, isHideMute } = this.props;
    setSettings({
      isHideMute: !isHideMute,
    });
  };

  handleOnPressListItem = (type) => {
    const {
      navigation: { navigate },
    } = this.props;
    switch (type) {
      case 'tag': {
        navigate(SCREENS.MuteTagsSettings);
        break;
      }
      case 'user': {
        navigate(SCREENS.MuteUsersSettings);
        break;
      }
      default:
        break;
    }
  };

  render() {
    const { i18n, isHideMute } = this.props;
    return (
      <GroupedPage>
        <ListGroup>
          <PXListItem
            title={i18n.tagMuteSettings}
            right={rowChevron}
            onPress={() => this.handleOnPressListItem('tag')}
          />
          <PXListItem
            title={i18n.userMuteSettings}
            right={rowChevron}
            onPress={() => this.handleOnPressListItem('user')}
          />
        </ListGroup>
        <ListGroup>
          <PXListItem
            title={i18n.muteSettingsHide}
            right={() => (
              <Switch
                value={isHideMute}
                onValueChange={this.handleOnSwitchIsHideMute}
              />
            )}
          />
        </ListGroup>
      </GroupedPage>
    );
  }
}

export default connectLocalization(
  connect((state) => {
    const { isHideMute } = state.muteSettings;
    return {
      isHideMute,
    };
  }, muteSettingsActionCreators)(MuteSettings),
);
