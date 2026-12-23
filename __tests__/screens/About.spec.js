import React from 'react';
import renderer, { act } from 'react-test-renderer';

jest.mock('react-native-paper', () => ({
  withTheme: (Component) => (props) =>
    <Component {...props} theme={{ colors: {} }} />,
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
jest.mock('../../src/styles', () => ({ globalStyles: {} }));

const renderAbout = (os) => {
  let items;
  let openLink;
  jest.isolateModules(() => {
    require('react-native').Platform.OS = os;
    openLink = require('../../src/common/helpers/openLink');
    const About = require('../../src/screens/MyPage/About').default;
    let tree;
    act(() => {
      tree = renderer.create(<About />);
    });
    items = tree.root.findAllByType('PXListItem');
    items.forEach((item) => item.props.onPress());
  });
  return { titles: items.map((item) => item.props.title), openLink };
};

describe('About', () => {
  it('has no dead "rate app" entry while the app is not in the App Store', () => {
    const { titles, openLink } = renderAbout('ios');

    expect(titles).toEqual(['Contact Us', 'Source Code']);
    expect(openLink).toHaveBeenCalledTimes(titles.length);
  });

  it('opens Google Play on Android', () => {
    const { titles, openLink } = renderAbout('android');

    expect(titles).toContain('Rate Google Play');
    expect(openLink).toHaveBeenCalledWith(
      expect.stringContaining('play.google.com'),
    );
  });
});
