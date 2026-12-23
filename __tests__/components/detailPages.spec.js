import React, { Component } from 'react';
import { Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import IllustDetailContent from '../../src/components/IllustDetailContent';
import NovelDetailContent from '../../src/components/NovelDetailContent';
import PXViewPager from '../../src/components/PXViewPager';

jest.mock('react-redux', () => ({
  connect: (createMapState) => (Content) => {
    const ReactLib = require('react');
    // The real connect() skips renders with equal props too.
    return ReactLib.memo((props) => {
      const [mapState] = ReactLib.useState(createMapState);
      return ReactLib.createElement(Content, {
        ...props,
        ...mapState(mockState, props),
      });
    });
  },
}));
jest.mock('react-native-paper', () => ({
  withTheme: (Content) => (props) => {
    const ReactLib = require('react');
    return ReactLib.createElement(Content, { ...props, theme: mockTheme });
  },
}));
jest.mock('react-native-pager-view', () => 'ViewPager');
jest.mock('../../src/common/selectors', () => ({
  makeGetTagsWithStatus: () => () => mockTags,
}));
jest.mock('../../src/components/DetailFooter', () => 'DetailFooter');
jest.mock('../../src/components/Loader', () => 'Loader');
jest.mock('../../src/components/OverlayMutedIndicator', () => 'Muted');
jest.mock('../../src/components/OverlayNovelPages', () => 'NovelPages');
jest.mock('../../src/components/PXCacheImageTouchable', () => 'CacheImage');
jest.mock('../../src/components/TagBottomSheet', () => 'TagBottomSheet');
jest.mock('../../src/components/UgoiraViewTouchable', () => 'Ugoira');

const mockTags = [];
const mockTheme = { colors: {} };
const mockState = {
  highlightTags: { items: [] },
  muteTags: { items: [] },
  muteUsers: { items: [] },
};

const items = Array.from({ length: 10 }, (_, id) => ({
  id,
  page_count: 1,
  user: { id: 1 },
  image_urls: { medium: `m${id}`, large: `l${id}` },
}));

// Renders its pages like the detail screens do.
class Screen extends Component {
  renderContent = ({ item, index: itemIndex }) => {
    const { Content, index } = this.props;
    return (
      <Content
        key={item.id}
        item={item}
        itemIndex={itemIndex}
        currentIndex={index}
      />
    );
  };

  render() {
    const { index } = this.props;
    return (
      <PXViewPager
        items={items}
        keyExtractor={(item) => item.id.toString()}
        index={index ?? 0}
        renderContent={this.renderContent}
      />
    );
  }
}

describe.each([
  ['illust', IllustDetailContent],
  ['novel', NovelDetailContent],
])('comments and related works of %s pages', (_type, Content) => {
  let tree;

  const open = (index) => {
    act(() => {
      tree = renderer.create(<Screen Content={Content} index={index} />);
    });
  };

  const swipeTo = (index) => {
    act(() => {
      tree.update(<Screen Content={Content} index={index} />);
    });
  };

  const getReadyPages = () =>
    tree.root
      .findAllByType('DetailFooter')
      .filter(({ props }) => props.isDetailPageReady)
      .map(({ props }) => props.item.id);

  afterEach(() => {
    act(() => {
      tree.unmount();
    });
    jest.restoreAllMocks();
  });

  describe.each(['android', 'ios'])('on %s', (os) => {
    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', os);
    });

    it('show on the page that is opened', () => {
      open(0);
      expect(getReadyPages()).toEqual([0]);
    });

    it('show on a page opened from a link', () => {
      open(undefined);
      expect(getReadyPages()).toContain(0);
    });

    it('show on a page that is swiped to', () => {
      open(0);
      swipeTo(1);
      expect(getReadyPages()).toContain(1);
      swipeTo(2);
      expect(getReadyPages()).toContain(2);
    });

    it('stay hidden on pages further away', () => {
      open(5);
      swipeTo(4);
      const farPages = getReadyPages().filter((id) => Math.abs(id - 4) > 1);
      expect(farPages).toEqual([]);
    });
  });
});
