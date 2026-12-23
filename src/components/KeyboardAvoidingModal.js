import React from 'react';
import { KeyboardAvoidingView, StyleSheet, View } from 'react-native';
import ScreenModal from './ScreenModal';

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});

// Shows its content in the part of the window above the keyboard. The inner
// View is needed because the Dialog of react-native-paper fills its parent
// with absolute positioning, which ignores the padding of the outer one.
const KeyboardAvoidingModal = ({ children, ...props }) => (
  // eslint-disable-next-line react/jsx-props-no-spreading
  <ScreenModal {...props}>
    <KeyboardAvoidingView behavior="padding" style={styles.container}>
      <View style={styles.container}>{children}</View>
    </KeyboardAvoidingView>
  </ScreenModal>
);

export default KeyboardAvoidingModal;
