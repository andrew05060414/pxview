import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { ScrollView } from 'react-native';
import { TextInput } from 'react-native-paper';
import AddIllustComment from '../../src/screens/Shared/AddIllustComment';
import AddNovelComment from '../../src/screens/Shared/AddNovelComment';
import ReplyIllustComment from '../../src/screens/Shared/ReplyIllustComment';
import ReplyNovelComment from '../../src/screens/Shared/ReplyNovelComment';

jest.mock('react-redux', () => ({ connect: () => (Component) => Component }));
jest.mock('react-native-loading-spinner-overlay', () => () => null);
jest.mock('../../src/components/PXThumbnail', () => () => null);
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Component) => (props) =>
    <Component {...props} i18n={{}} />,
}));

const commentItem = {
  id: 7,
  comment: 'the first comment',
  user: { id: 2, name: 'Writer', profile_image_urls: {} },
};

it.each([
  ['AddIllustComment', AddIllustComment, 'addIllustComment', [1, 'hello']],
  ['AddNovelComment', AddNovelComment, 'addNovelComment', [1, 'hello']],
  [
    'ReplyIllustComment',
    ReplyIllustComment,
    'addIllustComment',
    [1, 'hello', 7],
  ],
  ['ReplyNovelComment', ReplyNovelComment, 'addNovelComment', [1, 'hello', 7]],
])('%s sends the typed comment', (name, Screen, action, expected) => {
  const send = jest.fn();
  let options;
  let tree;
  act(() => {
    tree = renderer.create(
      <Screen
        {...{ [action]: send }}
        result={{}}
        route={{ params: { illustId: 1, novelId: 1, commentItem } }}
        navigation={{ setOptions: (value) => (options = value) }}
      />,
    );
  });
  expect(JSON.stringify(tree.toJSON()).includes(commentItem.comment)).toBe(
    name.startsWith('Reply'),
  );
  // a long comment to reply to must not leave the field behind the keyboard
  expect(
    tree.root.findByType(ScrollView).props.automaticallyAdjustKeyboardInsets,
  ).toBe(true);
  act(() => tree.root.findByType(TextInput).props.onChangeText('hello'));
  act(() => options.headerRight().props.onPress());
  expect(send.mock.calls).toEqual([expected]);
  act(() => tree.unmount());
});
