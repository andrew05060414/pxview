import { Dimensions, Platform, StatusBar } from 'react-native';

// Height the status bar takes off the window. Android has already moved the
// app below it, so the top inset is 0 there.
export const getStatusBarHeight = (insets) =>
  (Platform.OS === 'android' ? StatusBar.currentHeight : insets?.top) || 0;

export const HEADER_BACKGROUND_COLOR = '#2e97d8';
export const HEADER_TINT_COLOR = '#fff';
export const CARD_BACKGROUND_COLOR = '#fff';
export const PRIMARY_COLOR = '#2e97d8';
export const SECONDARY_COLOR = 'red';
export const BACKGROUND_COLOR = '#E9EBEE';
export const HIGHLIGHT_COLOR = 'green';
export const MUTE_COLOR = 'red';

export const getWindowWidth = () => Math.floor(Dimensions.get('window').width);
export const getWindowHeight = () =>
  Math.floor(Dimensions.get('window').height);

// https://material.io/guidelines/layout/structure.html#structure-app-bar
export const APPBAR_HEIGHT = Platform.OS === 'ios' ? 44 : 56;
export const getDrawerWidth = () =>
  getWindowWidth() - (Platform.OS === 'android' ? 56 : 64);
