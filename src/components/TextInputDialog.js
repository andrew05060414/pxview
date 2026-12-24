import React, { Component } from 'react';
import { Dialog, Button, TextInput } from 'react-native-paper';
import KeyboardAvoidingModal from './KeyboardAvoidingModal';
import { connectLocalization } from './Localization';
import GlassDialog from './GlassDialog';

class TextInputDialog extends Component {
  constructor(props) {
    super(props);
    this.state = {
      value: props.value || '',
    };
  }

  handleOnChangeText = (value) => {
    this.setState({ value });
  };

  handleOnSubmit = () => {
    const { onSubmit } = this.props;
    const { value } = this.state;
    onSubmit(value.trim());
  };

  render() {
    const { title, placeholder, onClose, i18n } = this.props;
    const { value } = this.state;
    return (
      <KeyboardAvoidingModal
        animationType="fade"
        transparent
        visible
        onRequestClose={onClose}
      >
        <GlassDialog dismissable={false} visible onDismiss={onClose}>
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Content>
            <TextInput
              value={value}
              placeholder={placeholder}
              onChangeText={this.handleOnChangeText}
              autoCapitalize="none"
              autoCorrect={false}
              onSubmitEditing={this.handleOnSubmit}
            />
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={onClose}>{i18n.cancel}</Button>
            <Button onPress={this.handleOnSubmit}>{i18n.ok}</Button>
          </Dialog.Actions>
        </GlassDialog>
      </KeyboardAvoidingModal>
    );
  }
}

export default connectLocalization(TextInputDialog);
