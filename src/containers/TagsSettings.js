import React, { Component } from 'react';
import { View, StyleSheet, FlatList, DeviceEventEmitter } from 'react-native';
import { withTheme, Divider, TextInput } from 'react-native-paper';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { connectLocalization } from '../components/Localization';
import BottomInset from '../components/BottomInset';
import { TopInsetView } from '../components/FloatingTop';
import {
  Card,
  GlassBackground,
  getGroupedRowStyle,
  groupedDividerStyle,
} from '../components/GroupedList';
import PXTouchable from '../components/PXTouchable';
import PXListItem from '../components/PXListItem';
import PXListItemRemoveButton from '../components/PXListItemRemoveButton';
import { globalStyles, globalStyleVariables } from '../styles';

const MAX_TAGS_COUNT = 200;

const styles = StyleSheet.create({
  inputCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 8,
    paddingRight: 12,
    paddingVertical: 4,
  },
  textInputContainer: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  addButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: globalStyleVariables.PRIMARY_COLOR,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  listContent: {
    paddingBottom: 16,
  },
});

class TagSettings extends Component {
  constructor(props) {
    super(props);
    this.state = {
      newTag: null,
    };
  }

  handleOnPressAddTag = () => {
    const { addTag, items, i18n } = this.props;
    const { newTag } = this.state;
    if (newTag) {
      if (items.length + 1 > MAX_TAGS_COUNT) {
        this.showToast(i18n.formatString(i18n.tagsMaxLimit, MAX_TAGS_COUNT));
        return;
      }
      addTag(newTag);
      this.textInput.clear(); // bug: not working on ios
      this.setState({
        newTag: null,
      });
    }
  };

  handleOnPressRemoveTag = (tag) => {
    const { removeTag } = this.props;
    removeTag(tag);
  };

  handleOnChangeFormInputText = (text) => {
    this.setState({ newTag: text });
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
          title={item}
          withDivider={false}
          right={() => (
            <PXListItemRemoveButton
              onPress={() => this.handleOnPressRemoveTag(item)}
            />
          )}
        />
      </View>
    );
  };

  render() {
    const { items, textInputPlaceholder, theme } = this.props;
    return (
      <View
        style={[
          globalStyles.container,
          { backgroundColor: theme.colors.background },
        ]}
      >
        <GlassBackground />
        <TopInsetView>
          <Card>
            <View style={styles.inputCard}>
              <TextInput
                ref={(ref) => (this.textInput = ref)}
                placeholder={textInputPlaceholder}
                autoCorrect={false}
                underlineColor="transparent"
                activeUnderlineColor="transparent"
                style={styles.textInputContainer}
                onChangeText={this.handleOnChangeFormInputText}
              />
              <PXTouchable
                hitSlop={{ top: 12, left: 12, bottom: 12, right: 12 }}
                style={styles.addButton}
                onPress={this.handleOnPressAddTag}
              >
                <Ionicons name="add" size={22} color="#fff" />
              </PXTouchable>
            </View>
          </Card>
        </TopInsetView>
        <FlatList
          data={items}
          keyExtractor={(item) => item}
          renderItem={this.renderItem}
          contentContainerStyle={styles.listContent}
          ListFooterComponent={BottomInset}
        />
      </View>
    );
  }
}

export default withTheme(connectLocalization(TagSettings));
