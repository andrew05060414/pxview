import React, { useState } from 'react';
import { FlatList, Modal } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import {
  createNavigationContainerRef,
  createNavigatorFactory,
  NavigationContainer,
  StackActions,
  StackRouter,
  useNavigationBuilder,
} from '@react-navigation/native';
import NovelViewer from '../../src/components/NovelViewer';
import PXBottomSheet from '../../src/components/PXBottomSheet';
import SingleChoiceDialog from '../../src/components/SingleChoiceDialog';
import TagsFilterModal from '../../src/components/TagsFilterModal';
import TextInputDialog from '../../src/components/TextInputDialog';

jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('react-native-tab-view', () => ({}));
jest.mock('../../src/components/PXTabView', () => ({
  navigationState: { routes, index },
  renderScene,
}) => renderScene({ route: routes[index] }));
jest.mock('../../src/components/NovelInlineImage', () => () => null);
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Component) => (props) =>
    <Component {...props} i18n={{}} />,
}));

// A stack without native views: it renders every screen it holds.
const StackNavigator = (props) => {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(
    StackRouter,
    props,
  );
  return (
    <NavigationContent>
      {state.routes.map(({ key }) => (
        <React.Fragment key={key}>{descriptors[key].render()}</React.Fragment>
      ))}
    </NavigationContent>
  );
};
const Stack = createNavigatorFactory(StackNavigator)();

let openModal;

// Keeps the open flag, as the screens do.
const withOpenFlag = (renderModal) => () => {
  const [isOpen, setIsOpen] = useState(false);
  openModal = () => setIsOpen(true);
  return renderModal(isOpen, () => setIsOpen(false));
};

const SheetScreen = withOpenFlag((isOpen, close) => (
  <PXBottomSheet visible={isOpen} onCancel={close} />
));
const TabScreen = () => (
  <Stack.Navigator>
    <Stack.Screen name="Tab" component={SheetScreen} />
  </Stack.Navigator>
);
const ReaderScreen = () => {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <NovelViewer
      novelId={1}
      items={['text']}
      index={0}
      fontSize={16}
      lineHeight={1.6}
      i18n={{}}
      menuOpen={menuOpen}
      onToggleHeader={() => setMenuOpen((isOpen) => !isOpen)}
      onHideMenu={() => setMenuOpen(false)}
      onIndexChange={() => {}}
    />
  );
};

describe('a Modal of a screen', () => {
  const navigation = createNavigationContainerRef();
  let tree;

  const start = (Screen, dialog = null) =>
    act(() => {
      tree = renderer.create(
        <NavigationContainer ref={navigation}>
          <Stack.Navigator>
            <Stack.Screen name="First" component={Screen} />
            <Stack.Screen name="Linked">{() => null}</Stack.Screen>
          </Stack.Navigator>
          {dialog}
        </NavigationContainer>,
      );
    });
  const settle = () => act(() => jest.advanceTimersByTime(1000));
  const isShown = () =>
    tree.root.findAllByType(Modal).some(({ props }) => props.visible);

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    act(() => tree.unmount());
    jest.useRealTimers();
  });

  test.each([
    ['bottom sheet', SheetScreen],
    ['bottom sheet of a tab', TabScreen],
    [
      'tag filter',
      withOpenFlag((isOpen, close) => (
        <TagsFilterModal isOpen={isOpen} onPressCloseButton={close} />
      )),
    ],
    [
      'list of choices',
      withOpenFlag((isOpen, close) => (
        <SingleChoiceDialog items={[]} visible={isOpen} onPressCancel={close} />
      )),
    ],
    [
      'text dialog',
      withOpenFlag(
        (isOpen, close) => isOpen && <TextInputDialog onClose={close} />,
      ),
    ],
    ['page slider of the reader', ReaderScreen],
  ])('%s closes when a link opens another screen', (name, Screen) => {
    start(Screen);
    const isReader = Screen === ReaderScreen;
    const isOpen = () => isReader
      ? tree.root.findAllByProps({ testID: 'novel-progress-slider' }).length > 0
      : isShown();
    if (isReader) {
      const list = tree.root.findByType(FlatList);
      act(() => {
        list.props.onLayout({ nativeEvent: { layout: { height: 800 } } });
        list.props.onContentSizeChange(360, 3000);
        list.props.onScroll({ nativeEvent: { contentOffset: { y: 1000 } } });
      });
    }
    const open = () => {
      act(() => {
        if (isReader) {
          const pill = tree.root.findAllByProps({ testID: 'novel-progress-label' })[0];
          pill.props.onAccessibilityAction({ nativeEvent: { actionName: 'activate' } });
        } else {
          openModal();
        }
      });
      settle();
    };
    open();
    expect(isOpen()).toBe(true);

    act(() => navigation.dispatch(StackActions.push('Linked')));
    expect(isOpen()).toBe(false);
    settle();
    act(() => navigation.goBack());
    expect(isOpen()).toBe(false);

    open();
    expect(isOpen()).toBe(true);
  });

  test('a dialog outside of the screens stays open', () => {
    start(() => null, <SingleChoiceDialog items={[]} visible />);
    expect(isShown()).toBe(true);
    act(() => navigation.dispatch(StackActions.push('Linked')));
    expect(isShown()).toBe(true);
  });
});
