import React, { Component } from 'react';
import { Dimensions, FlatList, Platform, ScrollView } from 'react-native';
import ViewPager from 'react-native-pager-view';
import renderer, { act } from 'react-test-renderer';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import IllustDetailContent from '../../src/components/IllustDetailContent';
import NovelDetailContent from '../../src/components/NovelDetailContent';
import PXViewPager from '../../src/components/PXViewPager';
import IllustComments from '../../src/screens/Shared/IllustComments';
import rootReducer from '../../src/common/reducers';
import { fetchIllustCommentsSuccess } from '../../src/common/actions/illustComments';
import { fetchRelatedIllustsSuccess } from '../../src/common/actions/relatedIllusts';

jest.mock('react-native-offline', () => ({ reducer: (state = {}) => state }));
jest.mock('../../src/common/helpers/i18n', () => ({ getLanguage: () => 'en' }));
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Content) => (props) => {
    const ReactLib = require('react');
    return ReactLib.createElement(Content, { ...props, i18n: {} });
  },
}));
// The parts of a page that send no requests.
jest.mock('../../src/components/HOC/enhancePostComment', () => (Content) => (
  props,
) => {
  const ReactLib = require('react');
  return ReactLib.createElement(Content, { ...props, verificationEmail: {} });
});
jest.mock('../../src/components/CommentList', () => 'CommentList');
jest.mock('../../src/components/IllustItem', () => 'IllustItem');
jest.mock('../../src/components/NovelItem', () => 'NovelItem');
jest.mock('../../src/components/IllustList', () => 'IllustList');
jest.mock('../../src/components/NovelList', () => 'NovelList');
jest.mock('../../src/components/NoResult', () => 'NoResult');
jest.mock('../../src/components/Loader', () => 'Loader');
jest.mock('../../src/components/PXCacheImageTouchable', () => 'CacheImage');
jest.mock('../../src/components/PXThumbnail', () => 'PXThumbnail');
jest.mock('../../src/components/TagBottomSheet', () => 'TagBottomSheet');
jest.mock('../../src/components/Tags', () => 'Tags');
jest.mock('../../src/components/UgoiraViewTouchable', () => 'Ugoira');
jest.mock('../../src/containers/FollowButtonContainer', () => 'Follow');
jest.mock('../../src/containers/IllustCommentReplies', () => 'Replies');
jest.mock('../../src/containers/NovelCommentReplies', () => 'Replies');
jest.mock('react-native-htmlview', () => 'HtmlView');
jest.mock('react-native-loading-spinner-overlay', () => 'Spinner');

const { width: WIDTH } = Dimensions.get('window');

// The page at index 5 shows the work 15, and so on.
const makeItems = (extra) =>
  Array.from({ length: 10 }, (_, index) => index + 10).map((id) => ({
    id,
    page_count: 1,
    tags: [],
    user: { id: 1, name: 'U', profile_image_urls: {} },
    image_urls: { medium: `m${id}`, large: `l${id}` },
    ...extra(id),
  }));

const illusts = makeItems(() => ({}));
const novels = makeItems((id) => ({
  text_length: 100,
  series: { id: id + 100, title: 'S' },
}));

// Renders and changes its pages like the detail screens do.
class Screen extends Component {
  state = { index: this.props.index };

  handleOnPageSelected = (index) => {
    this.setState({ index });
  };

  renderContent = ({ item, index: itemIndex }) => {
    const { Content } = this.props;
    return (
      <Content
        key={item.id}
        item={item}
        itemIndex={itemIndex}
        currentIndex={this.state.index}
        navigation={{ setOptions: () => {} }}
        route={{ key: 'Detail-1', params: {} }}
      />
    );
  };

  render() {
    const { index = 0 } = this.state;
    return (
      <PXViewPager
        items={this.props.items}
        keyExtractor={(item) => item.id.toString()}
        index={index}
        renderContent={this.renderContent}
        onPageSelected={this.handleOnPageSelected}
      />
    );
  }
}

describe.each(['android', 'ios'])('the pages of the detail view on %s', (os) => {
  let requests;
  let store;
  let tree;

  const layOutPager = (index) => {
    if (os === 'android') {
      return;
    }
    // Without a layout the list keeps the pages of its first render.
    const layout = { width: WIDTH, height: 800 };
    const contentSize = { width: WIDTH * 10, height: 800 };
    const nativeEvent = {
      contentOffset: { x: WIDTH * index, y: 0 },
      contentSize,
      layoutMeasurement: layout,
    };
    const { props } = tree.root.findByType(FlatList).findByType(ScrollView);
    act(() => {
      props.onLayout({ nativeEvent: { layout } });
      props.onContentSizeChange(contentSize.width, contentSize.height);
      props.onScroll({ nativeEvent, timeStamp: index });
    });
    act(() => {
      jest.runOnlyPendingTimers();
    });
  };

  const open = (Content, items, index) => {
    requests = [];
    store = createStore((state, action) => {
      if (action.type.endsWith('REQUEST')) {
        const { illustId, novelId, seriesId } = action.payload;
        requests.push(
          `${action.type.slice(6, -8)} ${illustId ?? novelId ?? seriesId}`,
        );
      }
      return rootReducer(state, action);
    });
    act(() => {
      tree = renderer.create(
        <Provider store={store}>
          <Screen Content={Content} items={items} index={index} />
        </Provider>,
      );
    });
    layOutPager(index ?? 0);
  };

  const swipeTo = (index) => {
    requests.length = 0;
    layOutPager(index);
    act(() => {
      if (os === 'android') {
        tree.root
          .findByType(ViewPager)
          .props.onPageSelected({ nativeEvent: { position: index } });
      } else {
        tree.root.findByType(FlatList).props.onMomentumScrollEnd({
          nativeEvent: {
            contentOffset: { x: WIDTH * index },
            layoutMeasurement: { width: WIDTH },
          },
        });
      }
    });
  };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.replaceProperty(Platform, 'OS', os);
  });

  afterEach(() => {
    act(() => {
      tree.unmount();
    });
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  const ofIllust = (id) => [`ILLUST_COMMENTS ${id}`, `RELATED_ILLUSTS ${id}`];
  const ofNovel = (id) => [`NOVEL_COMMENTS ${id}`, `NOVEL_SERIES ${id + 100}`];

  it.each([
    ['illust', IllustDetailContent, illusts, ofIllust],
    ['novel', NovelDetailContent, novels, ofNovel],
  ])(
    '%s: only the page that is shown loads its sections',
    (_type, Content, items, requestsOf) => {
      open(Content, items, 5);
      expect(requests).toEqual(requestsOf(15));
      swipeTo(6);
      expect(requests).toEqual(requestsOf(16));
    },
  );

  it.each([
    ['illust', IllustDetailContent, illusts, ofIllust],
    ['novel', NovelDetailContent, novels, ofNovel],
  ])(
    '%s: a work opened from a link has no index and loads at once',
    (_type, Content, items, requestsOf) => {
      open(Content, items.slice(0, 1), undefined);
      expect(requests).toEqual(requestsOf(10));
    },
  );

  it('swiping back to a page that was shown loads nothing again', () => {
    open(IllustDetailContent, illusts, 5);
    act(() => {
      store.dispatch(fetchIllustCommentsSuccess({}, [], 15, null));
      store.dispatch(fetchRelatedIllustsSuccess({}, [], 15, null));
    });
    const getPagesWithSections = () =>
      tree.root
        .findAllByType(IllustComments)
        .map(({ props }) => props.illustId);
    expect(getPagesWithSections()).toEqual([15]);

    swipeTo(6);
    expect(getPagesWithSections()).toEqual([15, 16]);
    swipeTo(5);
    expect(getPagesWithSections()).toEqual([15, 16]);
    expect(requests).toEqual([]);

    // far enough for the page to be unmounted
    [6, 7, 8, 7, 6, 5].forEach(swipeTo);
    expect(getPagesWithSections()).toContain(15);
    expect(requests).toEqual([]);
  });
});
