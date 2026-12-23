import React from 'react';
import renderer, { act } from 'react-test-renderer';
import {
  DeviceEventEmitter,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { HeaderHeightContext } from '@react-navigation/elements';
import AISettings from '../../src/screens/MyPage/AISettings';
import Backup from '../../src/screens/MyPage/Backup';
import Feedback from '../../src/screens/MyPage/Feedback';

jest.mock('react-redux', () => ({
  connect: () => (Component) => Component,
  useDispatch: () => jest.fn(),
  useSelector: () => ({}),
}));
jest.mock('react-native-localize', () => ({}));
jest.mock('react-native-loading-spinner-overlay', () => () => null);
jest.mock('react-native-vector-icons/FontAwesome', () => () => null);
jest.mock('../../src/common/helpers/firebase', () => ({}));
jest.mock('../../src/components/PXListItem', () => () => null);
jest.mock('../../src/screens/MyPage/EventSettings', () => () => null);
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Component) => (props) =>
    <Component {...props} i18n={{}} />,
  useLocalization: () => ({ i18n: {} }),
}));

const HEADER = 103;
const WINDOW_HEIGHT = 852;
const KEYBOARD_TOP = 516;

describe('text fields and the iOS keyboard', () => {
  test('a long feedback ends above the keyboard', async () => {
    let tree;
    await act(async () => {
      tree = renderer.create(
        <HeaderHeightContext.Provider value={HEADER}>
          <Feedback user={{}} navigation={{ setOptions: () => {} }} />
        </HeaderHeightContext.Provider>,
      );
    });
    const area = tree.root.findByType(KeyboardAvoidingView);
    const layout = { x: 0, y: 0, width: 393, height: WINDOW_HEIGHT - HEADER };
    await act(async () => {
      area
        .findAllByType(View)[0]
        .props.onLayout({ persist: () => {}, nativeEvent: { layout } });
      DeviceEventEmitter.emit('keyboardWillShow', {
        duration: 0,
        easing: 'keyboard',
        endCoordinates: {
          screenX: 0,
          screenY: KEYBOARD_TOP,
          width: 393,
          height: WINDOW_HEIGHT - KEYBOARD_TOP,
        },
      });
    });
    expect(
      StyleSheet.flatten(area.findAllByType(View)[0].props.style).paddingBottom,
    ).toBe(WINDOW_HEIGHT - KEYBOARD_TOP);
    await act(async () => tree.unmount());
  });

  test.each([
    ['AI settings', AISettings],
    ['backup', Backup],
  ])('%s can be scrolled to the last field', (_name, Screen) => {
    let tree;
    act(() => {
      tree = renderer.create(<Screen />);
    });
    expect(
      tree.root.findByType(ScrollView).props.automaticallyAdjustKeyboardInsets,
    ).toBe(true);
    act(() => tree.unmount());
  });
});
