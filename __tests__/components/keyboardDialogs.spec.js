import React from 'react';
import renderer, { act } from 'react-test-renderer';
import {
  DeviceEventEmitter,
  KeyboardAvoidingView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import ModalForm from '../../src/components/ModalForm';
import TextInputDialog from '../../src/components/TextInputDialog';
import BookmarkModal from '../../src/containers/BookmarkModal';

jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Component) => (props) =>
    <Component {...props} i18n={{ ok: 'OK', save: 'OK' }} />,
}));
jest.mock('react-native-loading-spinner-overlay', () => () => null);

const WINDOW_HEIGHT = 800;
const KEYBOARD_TOP = 500;

const layout = { x: 0, y: 0, width: 400, height: WINDOW_HEIGHT };

describe('dialogs with a text field', () => {
  test.each([
    ['text dialog', <TextInputDialog title="Exclude" onClose={() => {}} />],
    [
      'form dialog',
      <ModalForm title="Form" onClose={() => {}}>
        <TextInput />
      </ModalForm>,
    ],
    [
      'like dialog',
      <BookmarkModal
        id={1}
        isBookmark
        onPressBookmark={() => {}}
        onPressRemoveBookmark={() => {}}
        onModalClose={() => {}}
        loading={false}
        loaded
        item={{ restrict: 'public', tags: [] }}
      />,
    ],
  ])('%s keeps its buttons above the keyboard', async (_name, dialog) => {
    let tree;
    await act(async () => {
      tree = renderer.create(
        <SafeAreaProvider
          initialMetrics={{
            frame: layout,
            insets: { top: 0, right: 0, bottom: 0, left: 0 },
          }}
        >
          {dialog}
        </SafeAreaProvider>,
      );
    });
    const area = tree.root.findByType(KeyboardAvoidingView);
    expect(
      area
        .findAllByType(Text)
        .some(({ props }) => [].concat(props.children).includes('OK')),
    ).toBe(true);
    expect(StyleSheet.flatten(area.props.style).flex).toBe(1);

    const outer = area.findAllByType(View)[0];
    await act(async () => {
      outer.props.onLayout({ persist: () => {}, nativeEvent: { layout } });
      DeviceEventEmitter.emit('keyboardWillShow', {
        duration: 0,
        easing: 'keyboard',
        endCoordinates: {
          screenX: 0,
          screenY: KEYBOARD_TOP,
          width: 400,
          height: WINDOW_HEIGHT - KEYBOARD_TOP,
        },
      });
    });
    const [padded, content] = area
      .findAllByType(View)
      .map(({ props }) => StyleSheet.flatten(props.style));
    expect(padded.paddingBottom).toBe(WINDOW_HEIGHT - KEYBOARD_TOP);
    // Dialog is positioned absolutely, only a smaller parent moves it
    expect(content).toEqual({ flex: 1 });
    await act(async () => tree.unmount());
  });
});
