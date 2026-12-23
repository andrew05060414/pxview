import React, { useContext, useEffect, useState } from 'react';
import { DeviceEventEmitter } from 'react-native';
import { Snackbar } from 'react-native-paper';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

const DURATION = 3000;

const PXSnackbar = () => {
  const [toast, setToast] = useState({ id: 0, message: null, visible: false });
  const insets = useContext(SafeAreaInsetsContext);

  const handleOnDismiss = () => {
    setToast((prevToast) => ({ ...prevToast, visible: false }));
  };

  useEffect(() => {
    let timer;
    const showToastListener = DeviceEventEmitter.addListener(
      'showToast',
      (message) => {
        // A Snackbar that is fading out does not come back, so start a new one.
        setToast(({ id, visible }) => ({
          id: visible ? id : id + 1,
          message,
          visible: true,
        }));
        clearTimeout(timer);
        timer = setTimeout(handleOnDismiss, DURATION);
      },
    );
    return () => {
      showToastListener.remove();
      clearTimeout(timer);
    };
  }, []);

  return (
    <Snackbar
      key={toast.id}
      visible={toast.visible}
      onDismiss={handleOnDismiss}
      // The Snackbar would not restart its own timer for the next message.
      duration={Infinity}
      // There is nothing to press, so let taps reach the screen below.
      pointerEvents="none"
      theme={{
        isV3: false,
        colors: {
          surface: '#fff',
          onSurface: '#424242',
          accent: '#fff',
        },
      }}
      style={{
        position: 'absolute',
        bottom: 60 + (insets?.bottom || 0), // above the tab bar
        // opacity: 0.7,
      }}
    >
      {toast.message}
    </Snackbar>
  );
};

export default PXSnackbar;
