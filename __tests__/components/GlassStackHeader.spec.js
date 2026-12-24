import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { HeaderBackButton } from '@react-navigation/elements';
import { DefaultTheme, ThemeProvider } from '@react-navigation/native';
import GlassStackHeader from '../../src/components/GlassStackHeader';

jest.mock('../../src/common/helpers/liquidGlass', () => ({
  __esModule: true,
  default: true,
}));
jest.mock('@callstack/liquid-glass', () => ({
  LiquidGlassView: 'LiquidGlassView',
}));
const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ goBack: mockGoBack }),
}));

const render = (props) => {
  let tree;
  act(() => {
    tree = renderer.create(
      <ThemeProvider value={DefaultTheme}>
        <GlassStackHeader
          route={{ name: 'Settings' }}
          options={{}}
          {...props}
        />
      </ThemeProvider>,
    );
  });
  return tree.root;
};
const getTexts = (root) =>
  root.findAllByType(Text).map((node) => node.props.children);

test('shows what the page has set for the header of the system', () => {
  const root = render({
    back: { title: 'Main' },
    options: { title: '设置', headerRight: () => <Text>filter</Text> },
  });
  expect(getTexts(root)).toEqual(expect.arrayContaining(['设置', 'filter']));

  act(() => root.findByType(HeaderBackButton).props.onPress());
  expect(mockGoBack).toHaveBeenCalledTimes(1);
});

test('has no back button on the first page, and no empty glass on the right', () => {
  const root = render({ options: { headerRight: () => null } });
  expect(root.findAllByType(HeaderBackButton)).toHaveLength(0);
  expect(root.findAllByType('LiquidGlassView')).toHaveLength(0);
  expect(getTexts(root)).toEqual(['Settings']);
});
