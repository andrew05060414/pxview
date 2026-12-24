import React from 'react';
import renderer, { act } from 'react-test-renderer';
import moment from 'moment';

jest.mock('react-native-modal-datetime-picker', () => 'DateTimePicker');
jest.mock('react-native-vector-icons/Ionicons', () => 'Ionicons');
jest.mock('react-native-paper', () => {
  const ReactLib = require('react');
  return {
    withTheme: (Comp) => (props) =>
      ReactLib.createElement(Comp, {
        ...props,
        theme: { colors: { background: '#fff', text: '#000' } },
      }),
    useTheme: () => ({ colors: { background: '#fff', text: '#000' } }),
    Divider: 'Divider',
    Text: 'Text',
    Button: 'PaperButton',
  };
});
jest.mock('../../src/components/PXListItem', () => 'PXListItem');
jest.mock('../../src/components/Localization', () => {
  const ReactLib = require('react');
  return {
    connectLocalization: (Comp) => (props) =>
      ReactLib.createElement(Comp, { ...props, i18n: {} }),
  };
});

import SearchFilterPeriodDateModal from '../../src/screens/Shared/SearchFilterPeriodDateModal';

const listeners = {};
const navigation = {
  addListener: (type, listener) => {
    listeners[type] = listener;
    return () => delete listeners[type];
  },
};

test('the date pickers open on the dates already chosen', () => {
  let tree;
  act(() => {
    tree = renderer.create(
      <SearchFilterPeriodDateModal
        navigation={navigation}
        route={{ params: { startDate: '2024-01-05', endDate: '2024-02-10' } }}
      />,
    );
  });
  const openDates = () =>
    tree.root
      .findAllByType('DateTimePicker')
      .map(({ props }) => props.date && moment(props.date).format('YYYY-MM-DD'));
  expect(openDates()).toEqual(['2024-01-05', '2024-02-10']);

  act(() => {
    tree.root
      .findAllByType('DateTimePicker')[0]
      .props.onConfirm(new Date(2024, 0, 20, 15));
  });
  expect(openDates()).toEqual(['2024-01-20', '2024-02-10']);
});

test('the open date picker closes when a link opens another screen', () => {
  let tree;
  act(() => {
    tree = renderer.create(
      <SearchFilterPeriodDateModal
        navigation={navigation}
        route={{ params: {} }}
      />,
    );
  });
  const areOpen = () =>
    tree.root
      .findAllByType('DateTimePicker')
      .map(({ props }) => props.isVisible);
  [0, 1].forEach((index) => {
    act(() => tree.root.findAllByType('PXListItem')[index].props.onPress());
    expect(areOpen()).toEqual([index === 0, index === 1]);
    act(() => listeners.blur());
    expect(areOpen()).toEqual([false, false]);
  });
  act(() => tree.unmount());
  expect(listeners).toEqual({});
});
