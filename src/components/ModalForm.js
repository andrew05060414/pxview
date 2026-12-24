import React from 'react';
import { View } from 'react-native';
import { Dialog, Button } from 'react-native-paper';
import OverlaySpinner from 'react-native-loading-spinner-overlay';
import KeyboardAvoidingModal from './KeyboardAvoidingModal';
import { connectLocalization } from './Localization';
import GlassDialog from './GlassDialog';

const ModalForm = ({ children, title, loading, onSubmit, onClose, i18n }) => (
  <KeyboardAvoidingModal
    animationType="fade"
    transparent
    visible
    onRequestClose={onClose}
  >
    <GlassDialog dismissable={false} visible onDismiss={onClose}>
      <Dialog.Title>{title}</Dialog.Title>
      <Dialog.Content>
        <View>{children}</View>
        <OverlaySpinner visible={loading} />
      </Dialog.Content>
      <Dialog.Actions>
        <Button onPress={onClose}>{i18n.cancel}</Button>
        <Button onPress={onSubmit}>{i18n.ok}</Button>
      </Dialog.Actions>
    </GlassDialog>
  </KeyboardAvoidingModal>
);

export default connectLocalization(ModalForm);
