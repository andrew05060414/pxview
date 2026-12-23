import React, { useEffect, useState } from 'react';
import { DeviceEventEmitter, StyleSheet, View } from 'react-native';

// Test-app only (rendered when isExpBuild()). PXSnackbar shows each message for
// ~500 ms, too short for uiautomator, and release builds do not send console.log
// to logcat. This 1 px node keeps every message of the current process in its
// accessibility label so scripts/exp/screenshots.ps1 can assert on them.
const styles = StyleSheet.create({
  probe: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    width: 1,
    height: 1,
    opacity: 0.01,
  },
});

const ExpToastProbe = () => {
  const [messages, setMessages] = useState([]);
  useEffect(() => {
    const listener = DeviceEventEmitter.addListener('showToast', (text) => {
      setMessages((prev) => [...prev, String(text)]);
    });
    return () => listener.remove();
  }, []);
  return (
    <View
      accessible
      accessibilityLabel={['PXEXP_TOASTS', ...messages].join('\n')}
      pointerEvents="none"
      style={styles.probe}
    />
  );
};

export default ExpToastProbe;
