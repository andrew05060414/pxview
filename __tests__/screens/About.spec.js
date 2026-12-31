jest.mock('react-native-paper', () => ({
  withTheme: (Component) => (props) =>
    <Component {...props} theme={{ colors: {} }} />,
  useTheme: () => ({ colors: {} }),
  Divider: 'Divider',
  Text: 'Text',
}));
jest.mock('react-native-vector-icons/FontAwesome', () => 'FontAwesome');
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Component) => (props) =>
    (
      <Component
        {...props}
        i18n={{
          contactUs: 'Contact Us',
          rateApp: 'Rate {0}',
          sourceCode: 'Source Code',
          formatString: (text, name) => text.replace('{0}', name),
        }}
      />
    ),
}));
jest.mock('../../src/components/PXListItem', () => 'PXListItem');
jest.mock('../../src/common/helpers/openLink', () => jest.fn());
jest.mock('../../src/common/helpers/appUpdater', () => ({
  appUpdater: {
    checkForUpdates: jest.fn(),
  },
}));
jest.mock('../../src/styles', () => ({ globalStyles: {} }));

const renderAbout = (os) => {
  let items;
  let openLink;
  let appUpdater;
  jest.isolateModules(() => {
    // the page and the renderer have to share one copy of React
    const React = require('react');
    const renderer = require('react-test-renderer');
    const { act } = renderer;
    require('react-native').Platform.OS = os;
    openLink = require('../../src/common/helpers/openLink');
    appUpdater = require('../../src/common/helpers/appUpdater').appUpdater;
    const About = require('../../src/screens/MyPage/About').default;
    let tree;
    act(() => {
      tree = renderer.create(<About />);
    });
    items = tree.root.findAllByType('PXListItem');
    items.forEach((item) => item.props.onPress());
  });
  return {
    titles: items.map((item) => item.props.title),
    openLink,
    appUpdater,
  };
};

describe('About', () => {
  it('has no dead "rate app" entry while the app is not in the App Store', () => {
    const { titles, openLink, appUpdater } = renderAbout('ios');

    expect(titles).toEqual(['Contact Us', 'Source Code']);
    expect(openLink).toHaveBeenCalledTimes(titles.length);
    expect(appUpdater.checkForUpdates).not.toHaveBeenCalled();
  });

  it('opens Google Play and exposes manual update check on Android', () => {
    const { titles, openLink, appUpdater } = renderAbout('android');

    expect(titles).toContain('Check for updates');
    expect(titles).toContain('Rate Google Play');
    expect(appUpdater.checkForUpdates).toHaveBeenCalledWith(
      expect.objectContaining({ manual: true }),
    );
    expect(openLink).toHaveBeenCalledWith(
      expect.stringContaining('play.google.com'),
    );
  });
});
