import React, { Component } from 'react';
import { View, FlatList, DeviceEventEmitter, StyleSheet } from 'react-native';
import { connect } from 'react-redux';
import { Divider, withTheme } from 'react-native-paper';
import { connectLocalization } from '../../../components/Localization';
import BottomInset from '../../../components/BottomInset';
import { TopInsetList } from '../../../components/FloatingTop';
import {
  GlassBackground,
  getGroupedRowStyle,
  groupedDividerStyle,
} from '../../../components/GroupedList';
import PXListItem from '../../../components/PXListItem';
import PXListItemRemoveButton from '../../../components/PXListItemRemoveButton';
import PXThumbnail from '../../../components/PXThumbnail';
import EmptyStateView from '../../../components/EmptyStateView';
import * as muteUsersActionCreators from '../../../common/actions/muteUsers';
import { SCREENS } from '../../../common/constants';
import { globalStyles } from '../../../styles';

const styles = StyleSheet.create({
  listContent: {
    paddingBottom: 16,
  },
  avatar: {
    alignSelf: 'center',
    marginLeft: 8,
  },
});

class MuteUsersSettings extends Component {
  handleOnPressRemoveMuteUser = (userId) => {
    const { removeMuteUser } = this.props;
    removeMuteUser(userId);
  };

  handleOnPressUser = (userId) => {
    const {
      navigation: { push },
    } = this.props;
    push(SCREENS.UserDetail, { userId });
  };

  showToast = (message) => {
    DeviceEventEmitter.emit('showToast', message);
  };

  renderItem = ({ item, index }) => {
    const { items, theme } = this.props;
    return (
      <View style={getGroupedRowStyle(index, items.length, theme)}>
        {index > 0 && <Divider style={groupedDividerStyle} />}
        <PXListItem
          title={item.name}
          withDivider={false}
          left={() => (
            <View style={styles.avatar}>
              <PXThumbnail uri={item.profile_image_urls.medium} size={40} />
            </View>
          )}
          right={() => (
            <PXListItemRemoveButton
              onPress={() => this.handleOnPressRemoveMuteUser(item.id)}
            />
          )}
          onPress={() => this.handleOnPressUser(item.id)}
        />
      </View>
    );
  };

  render() {
    const { i18n, items, theme } = this.props;
    return (
      <View
        style={[
          globalStyles.container,
          { backgroundColor: theme.colors.background },
        ]}
      >
        <GlassBackground />
        {items.length ? (
          <TopInsetList>
            <FlatList
              data={items}
              keyExtractor={(item) => item.id.toString()}
              renderItem={this.renderItem}
              contentContainerStyle={styles.listContent}
              ListFooterComponent={BottomInset}
            />
          </TopInsetList>
        ) : (
          <EmptyStateView
            iconName="user-times"
            iconType="font-awesome"
            title={i18n.noMuteUser}
          />
        )}
      </View>
    );
  }
}

export default withTheme(
  connectLocalization(
    connect(
      (state) => ({
        items: state.muteUsers.items,
      }),
      muteUsersActionCreators,
    )(MuteUsersSettings),
  ),
);
