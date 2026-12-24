import React, { useContext, useEffect } from 'react';
import { Modal } from 'react-native';
import { NavigationContext, useIsFocused } from '@react-navigation/native';

const FocusedModal = ({ visible, onRequestClose, ...props }) => {
  const isFocused = useIsFocused();
  const isLeftOpen = visible && !isFocused;

  // Hidden at once, and closed so that it does not open again on return.
  useEffect(() => {
    if (isLeftOpen) {
      onRequestClose();
    }
  }, [isLeftOpen, onRequestClose]);

  return (
    <Modal
      // eslint-disable-next-line react/jsx-props-no-spreading
      {...props}
      visible={visible && isFocused}
      onRequestClose={onRequestClose}
    />
  );
};

// A Modal is drawn above all screens. One that was opened by a screen has to
// close when another screen opens, which a link from another app can do at any
// time. The dialogs of ModalRoot use it as well but belong to no screen.
const ScreenModal = (props) => {
  const isInsideScreen = !!useContext(NavigationContext);
  // eslint-disable-next-line react/jsx-props-no-spreading
  return isInsideScreen ? <FocusedModal {...props} /> : <Modal {...props} />;
};

export default ScreenModal;
