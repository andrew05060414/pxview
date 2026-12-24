import React from 'react';
import renderer, { act } from 'react-test-renderer';
import MyPage from '../../src/screens/MyPage/MyPage';

jest.mock('react-redux', () => ({ connect: () => (Component) => Component }));
jest.mock('react-native-paper', () => ({
  withTheme: (Component) => (props) =>
    <Component {...props} theme={{ colors: {} }} />,
  useTheme: () => ({ colors: {} }),
  Divider: 'Divider',
}));
jest.mock('react-native-vector-icons/Ionicons', () => 'Ionicons');
// the English texts of the app, so that a row without a text shows up
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Component) => (props) =>
    (
      <Component
        {...props}
        i18n={require('../../src/common/constants/strings/en.json')}
      />
    ),
}));
jest.mock('../../src/common/hooks/useScrollToTop', () => () => {});
jest.mock('../../src/components/UserCover', () => () => null);
jest.mock('../../src/components/PXListItem', () => 'PXListItem');

it('names every row of "my page"', () => {
  let tree;
  act(() => {
    tree = renderer.create(<MyPage user={{ id: 1 }} />);
  });

  expect(
    tree.root.findAllByType('PXListItem').map((row) => row.props.title),
  ).toEqual([
    'Submitted Works',
    'Connection',
    'Collection',
    'Browsing History',
    'Settings',
    'Feedback',
    'Logout',
  ]);
});
