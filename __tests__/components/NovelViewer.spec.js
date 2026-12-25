import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Linking } from 'react-native';

const mockIllustDetail = jest.fn();

jest.mock('../../src/common/helpers/apiClient', () => ({
  __esModule: true,
  default: {
    illustDetail: (...args) => mockIllustDetail(...args),
  },
}));

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('react-native-tab-view', () => {
  const React = require('react');
  const MockTabView = ({ navigationState, renderScene }) =>
    renderScene({
      route: navigationState.routes[navigationState.index],
    });

  return {
    __esModule: true,
    TabView: MockTabView,
    TabBar: () => null,
    ScrollPager: MockTabView,
  };
});
jest.mock('../../src/components/PXTabView', () => {
  const MockPXTabView = (props) => {
    const { navigationState, renderScene } = props;
    return renderScene({
      route: navigationState.routes[navigationState.index],
    });
  };

  return MockPXTabView;
});
jest.mock('../../src/components/PXImage', () => {
  const React = require('react');
  const { Image } = require('react-native');

  return function MockPXImage(props) {
    return React.createElement(Image, props);
  };
});
const {
  default: NovelViewer,
  chunkHtmlPreservingTags,
  splitHtmlIntoBlocks,
  estimateBlockHeight,
  computeScrollIndicatorThumb,
  SCROLL_INDICATOR_HIDE_DELAY,
  SCROLL_INDICATOR_FADE_DURATION,
} = require('../../src/components/NovelViewer');
const {
  clearNovelInlineImageCache,
} = require('../../src/components/NovelInlineImage');

const flushPromises = () => Promise.resolve();

const flattenStyle = (style) => (Array.isArray(style) ? style : [style]).filter(Boolean);

const hasStyleEntry = (style, expectedStyle) =>
  flattenStyle(style).some((entry) =>
    Object.entries(expectedStyle).every(([key, value]) => entry[key] === value),
  );

const findTextNode = (root, text) =>
  root.find((node) => node.type === 'Text' && node.props.children === text);

const findPressTarget = (node) => {
  let current = node;
  while (current) {
    if (typeof current.props.onPress === 'function') {
      return current;
    }
    current = current.parent;
  }

  return null;
};

const findNodeWithTextProps = (node, expectedStyle) => {
  let current = node;
  while (current) {
    if (
      current.props.selectable === true &&
      hasStyleEntry(current.props.style, expectedStyle)
    ) {
      return current;
    }
    current = current.parent;
  }

  return null;
};

const findAncestor = (node, predicate) => {
  let current = node;
  while (current) {
    if (predicate(current)) {
      return current;
    }
    current = current.parent;
  }

  return null;
};

const findHostNodeByAccessibilityLabel = (root, accessibilityLabel, type) =>
  root.find(
    (node) =>
      node.type === type &&
      node.props.accessibilityLabel === accessibilityLabel,
  );

const subtreeContainsText = (node, text) => {
  if (!node) {
    return false;
  }

  if (node.props && node.props.children === text) {
    return true;
  }

  return React.Children.toArray(node.props && node.props.children).some(
    (child) => {
      if (child === text) {
        return true;
      }

      if (!React.isValidElement(child)) {
        return false;
      }

      return subtreeContainsText(child, text);
    },
  );
};

const hasTextWithViewDescendant = (node) => {
  if (!node || !node.children) {
    return false;
  }

  if (
    node.type === 'Text' &&
    node.children.some(
      (child) =>
        child &&
        typeof child === 'object' &&
        (child.type === 'View' || hasTextWithViewDescendant(child)),
    )
  ) {
    return true;
  }

  return node.children.some(
    (child) =>
      child && typeof child === 'object' && hasTextWithViewDescendant(child),
  );
};

describe('NovelViewer inline images', () => {
  beforeEach(() => {
    mockIllustDetail.mockReset();
    mockIllustDetail.mockResolvedValue({ illust: {} });
    clearNovelInlineImageCache();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(
    () =>
      new Promise((resolve) => {
        setTimeout(resolve, 100);
      }),
  );

  it('renders the real inline image component for px-image nodes in the page flow', async () => {
    mockIllustDetail.mockResolvedValueOnce({
      illust: {
        width: 120,
        height: 60,
        image_urls: { large: 'https://example.com/inline.jpg' },
      },
    });

    let instance;
    await act(async () => {
      instance = renderer.create(
        <NovelViewer
          novelId={1}
          items={["before<px-image data-illust-id='24095674'></px-image>after"]}
          index={0}
          fontSize={16}
          lineHeight={1.6}
          onIndexChange={() => {}}
          onPressPageLink={() => {}}
          openModal={() => {}}
        />,
      );
      await flushPromises();
    });

    const inlineImage = findHostNodeByAccessibilityLabel(
      instance.root,
      'novel-inline-image-24095674',
      'Image',
    );

    expect(inlineImage.props.uri).toBe('https://example.com/inline.jpg');
    expect(inlineImage.props.resizeMode).toBe('contain');
  });

  it('keeps px-image tags intact when chunking long HTML pages', async () => {
    const prefix = 'a'.repeat(2998);
    const page = `${prefix}<px-image data-illust-id='24095674'></px-image>tail`;
    let instance;

    await act(async () => {
      instance = renderer.create(
        <NovelViewer
          novelId={1}
          items={[page]}
          index={0}
          fontSize={16}
          lineHeight={1.6}
          onIndexChange={() => {}}
          onPressPageLink={() => {}}
          openModal={() => {}}
        />,
      );
      await flushPromises();
    });

    expect(JSON.stringify(instance.toJSON())).toContain('novel-inline-image-24095674');
  });

  it('keeps px-image regions intact across chunk boundaries', () => {
    const prefix = 'a'.repeat(2950);
    const imageText = `${prefix}<px-image data-illust-id='24095674'></px-image>tail`;
    const chunks = chunkHtmlPreservingTags(imageText);

    expect(
      chunks.some(
        (chunk) =>
          chunk.includes("<px-image data-illust-id='24095674'>") &&
          chunk.includes('</px-image>'),
      ),
    ).toBe(true);
  });

  it('keeps protected-region chunks within the htmlview safety bound', () => {
    const chapterText = `<chapter>${'b'.repeat(4000)}</chapter>`;
    const chunks = chunkHtmlPreservingTags(chapterText);

    expect(chunks.every((chunk) => chunk.length <= 3000)).toBe(true);
    expect(
      chunks.every(
        (chunk) => chunk.includes('<chapter>') && chunk.includes('</chapter>'),
      ),
    ).toBe(true);
  });

  it('keeps chapter regions intact across chunk boundaries', () => {
    const prefix = 'a'.repeat(2950);
    const chapterText = `${prefix}<chapter>Chapter heading ${'b'.repeat(
      80,
    )}</chapter>`;
    const chunks = chunkHtmlPreservingTags(chapterText);

    expect(chunks.some((chunk) => chunk.includes('<chapter>') && chunk.includes('</chapter>'))).toBe(
      true,
    );
  });

  it('keeps jump regions intact across chunk boundaries', () => {
    const prefix = 'a'.repeat(2950);
    const jumpText = `${prefix}<jump page='2'>Jump label ${'c'.repeat(
      80,
    )}</jump>`;
    const chunks = chunkHtmlPreservingTags(jumpText);

    expect(chunks.some((chunk) => chunk.includes('<jump page=')
      && chunk.includes('</jump>'))).toBe(true);
  });

  it('keeps anchor-wrapped px-image regions intact across chunk boundaries', () => {
    const prefix = 'a'.repeat(2950);
    const anchorText = `${prefix}<a href='https://example.com'>before<px-image data-illust-id='24095674'></px-image>after</a>`;
    const chunks = chunkHtmlPreservingTags(anchorText);

    expect(chunks.every((chunk) => chunk.length <= 3000)).toBe(true);
    expect(
      chunks.some(
        (chunk) =>
          chunk.includes("<a href='https://example.com'>") &&
          chunk.includes("<px-image data-illust-id='24095674'>") &&
          chunk.includes('</px-image>') &&
          chunk.includes('</a>'),
      ),
    ).toBe(true);
  });

  it('keeps long anchor regions within the htmlview safety bound', () => {
    const anchorText = `<a href='https://example.com'>${'b'.repeat(
      4000,
    )}<px-image data-illust-id='24095674'></px-image>end</a>`;
    const chunks = chunkHtmlPreservingTags(anchorText);

    expect(chunks.every((chunk) => chunk.length <= 3000)).toBe(true);
    expect(
      chunks.every(
        (chunk) =>
          chunk.includes("<a href='https://example.com'>") &&
          chunk.includes('</a>'),
      ),
    ).toBe(true);
  });

  it('does not nest inline image views inside chapter text nodes', async () => {
    let instance;

    await act(async () => {
      instance = renderer.create(
        <NovelViewer
          novelId={1}
          items={[
            "<chapter>before<px-image data-illust-id='24095674'></px-image>after</chapter>",
          ]}
          index={0}
          fontSize={16}
          lineHeight={1.6}
          onIndexChange={() => {}}
          onPressPageLink={() => {}}
          openModal={() => {}}
        />,
      );
      await flushPromises();
    });

    const tree = instance.toJSON();

    expect(JSON.stringify(tree)).toContain('novel-inline-image-24095674');
    expect(hasTextWithViewDescendant(tree)).toBe(false);
  });

  it('does not nest inline image views inside anchor text containers', async () => {
    let instance;

    await act(async () => {
      instance = renderer.create(
        <NovelViewer
          novelId={1}
          items={[
            "<a href='https://example.com'>before<px-image data-illust-id='24095674'></px-image>after</a>",
          ]}
          index={0}
          fontSize={16}
          lineHeight={1.6}
          onIndexChange={() => {}}
          onPressPageLink={() => {}}
          openModal={() => {}}
        />,
      );
      await flushPromises();
    });

    const tree = instance.toJSON();

    expect(JSON.stringify(tree)).toContain('novel-inline-image-24095674');
    expect(hasTextWithViewDescendant(tree)).toBe(false);
  });

  it('renders inline image fallbacks from the real inline image component when loading fails', async () => {
    mockIllustDetail.mockResolvedValueOnce({ illust: {} });

    let instance;
    await act(async () => {
      instance = renderer.create(
        <NovelViewer
          novelId={1}
          items={["before<px-image data-illust-id='24095674'></px-image>after"]}
          index={0}
          fontSize={16}
          lineHeight={1.6}
          onIndexChange={() => {}}
          onPressPageLink={() => {}}
          openModal={() => {}}
        />,
      );
      await flushPromises();
    });

    const fallback = findHostNodeByAccessibilityLabel(
      instance.root,
      'novel-inline-image-24095674',
      'Text',
    );

    expect(fallback.props.children).toBe(
      'Image unavailable (illust detail has no usable url)',
    );
  });

  it('renders uploaded novel images from embedded image metadata in the page flow', async () => {
    let instance;
    await act(async () => {
      instance = renderer.create(
        <NovelViewer
          novelId={1}
          items={[
            "before<px-image data-illust-id='24115550' data-image-kind='uploadedimage'></px-image>after",
          ]}
          embeddedImages={{
            24115550: {
              width: 400,
              height: 200,
              urls: { original: 'https://example.com/uploaded-inline.jpg' },
            },
          }}
          index={0}
          fontSize={16}
          lineHeight={1.6}
          onIndexChange={() => {}}
          onPressPageLink={() => {}}
          openModal={() => {}}
        />,
      );
      await flushPromises();
    });

    const inlineImage = findHostNodeByAccessibilityLabel(
      instance.root,
      'novel-inline-image-24115550',
      'Image',
    );

    expect(inlineImage.props.uri).toBe('https://example.com/uploaded-inline.jpg');
    expect(mockIllustDetail).not.toHaveBeenCalled();
  });

  it('renders chapter text after the custom chapter renderer rewrite', () => {
    let instance;
    act(() => {
      instance = renderer.create(
        <NovelViewer
          novelId={1}
          items={['<chapter>Chapter title</chapter>body']}
          index={0}
          fontSize={16}
          lineHeight={1.6}
          onIndexChange={() => {}}
          onPressPageLink={() => {}}
          openModal={() => {}}
        />,
      );
    });

    const renderedTexts = instance.root
      .findAll((node) => node.type === 'Text')
      .map((node) => node.props.children)
      .filter((child) => typeof child === 'string');
    expect(renderedTexts).toContain('Chapter title');
    expect(renderedTexts.join('')).not.toContain('<chapter>');
  });

  it('keeps jump-link behavior after the custom chapter renderer rewrite', () => {
    const onPressPageLink = jest.fn();
    let instance;
    act(() => {
      instance = renderer.create(
      <NovelViewer
        novelId={1}
        items={["<jump page='2'>2ページへ</jump>"]}
        index={0}
        fontSize={16}
        lineHeight={1.6}
        onIndexChange={() => {}}
        onPressPageLink={onPressPageLink}
        openModal={() => {}}
      />,
    );
    });

    const jumpNode = instance.root.find(
      (node) => typeof node.props.onPress === 'function',
    );

    act(() => {
      jumpNode.props.onPress();
    });

    expect(onPressPageLink).toHaveBeenCalledWith('2');
  });

  it('preserves inherited text props for plain anchor text', () => {
    const openURL = jest
      .spyOn(Linking, 'openURL')
      .mockResolvedValue(undefined);
    const onHideMenu = jest.fn();
    let instance;
    act(() => {
      instance = renderer.create(
      <NovelViewer
        novelId={1}
        items={["<a href='https://example.com'>Example link</a>"]}
        index={0}
        fontSize={18}
        lineHeight={1.8}
        onIndexChange={() => {}}
        onPressPageLink={() => {}}
        menuOpen
        onHideMenu={onHideMenu}
      />,
    );
    });

    const linkText = findTextNode(instance.root, 'Example link');
    const linkPressTarget = findPressTarget(linkText);
    const linkTextPropsTarget = findNodeWithTextProps(linkText, {
      fontSize: 18,
      lineHeight: 32.4,
    });

    expect(linkPressTarget).not.toBeNull();
    expect(linkTextPropsTarget).not.toBeNull();

    act(() => {
      linkPressTarget.props.onPress();
    });

    expect(openURL).toHaveBeenCalledWith('https://example.com');
    expect(onHideMenu).toHaveBeenCalledTimes(1);
  });

  it('preserves inherited text props for plain jump text', () => {
    const onPressPageLink = jest.fn();
    const onHideMenu = jest.fn();
    let instance;
    act(() => {
      instance = renderer.create(
      <NovelViewer
        novelId={1}
        items={["<jump page='2'>Next page</jump>"]}
        index={0}
        fontSize={18}
        lineHeight={1.8}
        onIndexChange={() => {}}
        onPressPageLink={onPressPageLink}
        menuOpen
        onHideMenu={onHideMenu}
      />,
    );
    });

    const jumpText = findTextNode(instance.root, 'Next page');
    const jumpPressTarget = findPressTarget(jumpText);
    const jumpTextPropsTarget = findNodeWithTextProps(jumpText, {
      fontSize: 18,
      lineHeight: 32.4,
    });

    expect(jumpPressTarget).not.toBeNull();
    expect(jumpTextPropsTarget).not.toBeNull();

    act(() => {
      jumpPressTarget.props.onPress();
    });

    expect(onPressPageLink).toHaveBeenCalledWith('2');
    expect(onHideMenu).toHaveBeenCalledTimes(1);
  });

  it('preserves anchor press behavior for nested markup inside anchor content', () => {
    const openURL = jest
      .spyOn(Linking, 'openURL')
      .mockResolvedValue(undefined);
    let instance;
    act(() => {
      instance = renderer.create(
      <NovelViewer
        novelId={1}
        items={["<a href='https://example.com'><b>Bold link</b></a>"]}
        index={0}
        fontSize={16}
        lineHeight={1.6}
        onIndexChange={() => {}}
        onPressPageLink={() => {}}
        openModal={() => {}}
      />,
    );
    });

    const linkText = findTextNode(instance.root, 'Bold link');
    const linkPressTarget = findPressTarget(linkText);

    expect(linkPressTarget).not.toBeNull();

    act(() => {
      linkPressTarget.props.onPress();
    });

    expect(openURL).toHaveBeenCalledWith('https://example.com');
  });

  it('preserves jump press behavior for nested markup inside jump content', () => {
    const onPressPageLink = jest.fn();
    let instance;
    act(() => {
      instance = renderer.create(
      <NovelViewer
        novelId={1}
        items={["<jump page='2'><b>Next page</b></jump>"]}
        index={0}
        fontSize={16}
        lineHeight={1.6}
        onIndexChange={() => {}}
        onPressPageLink={onPressPageLink}
        openModal={() => {}}
      />,
    );
    });

    const jumpText = findTextNode(instance.root, 'Next page');
    const jumpPressTarget = findPressTarget(jumpText);

    expect(jumpPressTarget).not.toBeNull();

    act(() => {
      jumpPressTarget.props.onPress();
    });

    expect(onPressPageLink).toHaveBeenCalledWith('2');
  });

  it('preserves chapter styling for nested markup inside chapter content', () => {
    let instance;
    act(() => {
      instance = renderer.create(
      <NovelViewer
        novelId={1}
        items={['<chapter><b>Chapter title</b></chapter>']}
        index={0}
        fontSize={16}
        lineHeight={1.6}
        onIndexChange={() => {}}
        onPressPageLink={() => {}}
        openModal={() => {}}
      />,
    );
    });

    const chapterText = findTextNode(instance.root, 'Chapter title');
    const chapterTextPropsTarget = findNodeWithTextProps(chapterText, {
      fontSize: 20,
      fontWeight: 'bold',
    });

    expect(chapterTextPropsTarget).not.toBeNull();
  });

  it('decodes html entities in custom chapter text rendering', () => {
    let instance;
    act(() => {
      instance = renderer.create(
      <NovelViewer
        novelId={1}
        items={['<chapter>Fish &amp; Chips</chapter>']}
        index={0}
        fontSize={16}
        lineHeight={1.6}
        onIndexChange={() => {}}
        onPressPageLink={() => {}}
        openModal={() => {}}
      />,
    );
    });

    expect(findTextNode(instance.root, 'Fish & Chips')).toBeDefined();
  });

  it('decodes html entities in custom jump text rendering', () => {
    let instance;
    act(() => {
      instance = renderer.create(
      <NovelViewer
        novelId={1}
        items={["<jump page='2'>Tom &amp; Jerry</jump>"]}
        index={0}
        fontSize={16}
        lineHeight={1.6}
        onIndexChange={() => {}}
        onPressPageLink={() => {}}
        openModal={() => {}}
      />,
    );
    });

    expect(findTextNode(instance.root, 'Tom & Jerry')).toBeDefined();
  });

  it('decodes html entities in custom anchor text and href rendering', () => {
    const openURL = jest
      .spyOn(Linking, 'openURL')
      .mockResolvedValue(undefined);
    let instance;
    act(() => {
      instance = renderer.create(
      <NovelViewer
        novelId={1}
        items={[
          "<a href='https://example.com?first=1&amp;second=2'>A &amp; B</a>",
        ]}
        index={0}
        fontSize={16}
        lineHeight={1.6}
        onIndexChange={() => {}}
        onPressPageLink={() => {}}
        openModal={() => {}}
      />,
    );
    });

    const linkText = findTextNode(instance.root, 'A & B');
    const linkPressTarget = findPressTarget(linkText);

    expect(linkPressTarget).not.toBeNull();

    act(() => {
      linkPressTarget.props.onPress();
    });

    expect(openURL).toHaveBeenCalledWith(
      'https://example.com?first=1&second=2',
    );
  });

  it('keeps anchor text and inline images in the same text flow container', async () => {
    mockIllustDetail.mockResolvedValueOnce({
      illust: {
        width: 100,
        height: 100,
        image_urls: { large: 'https://example.com/anchor-inline.jpg' },
      },
    });
    const openURL = jest
      .spyOn(Linking, 'openURL')
      .mockResolvedValue(undefined);
    let instance;
    await act(async () => {
      instance = renderer.create(
        <NovelViewer
          novelId={1}
          items={[
            "<a href='https://example.com'>before<px-image data-illust-id='24095674'></px-image>after</a>",
          ]}
          index={0}
          fontSize={16}
          lineHeight={1.6}
          onIndexChange={() => {}}
          onPressPageLink={() => {}}
          openModal={() => {}}
        />,
      );
      await flushPromises();
    });

    const inlineImage = findHostNodeByAccessibilityLabel(
      instance.root,
      'novel-inline-image-24095674',
      'Image',
    );
    const inlineTextContainer = findAncestor(
      inlineImage,
      (node) =>
        node.type === 'Text' &&
        subtreeContainsText(node, 'before') &&
        subtreeContainsText(node, 'after'),
    );

    expect(inlineTextContainer).not.toBeNull();

    act(() => {
      inlineTextContainer.props.onPress();
    });

    expect(openURL).toHaveBeenCalledWith('https://example.com');
  });

  it('preserves anchor presses when the tap starts from the inline image node itself', async () => {
    mockIllustDetail.mockResolvedValueOnce({
      illust: {
        width: 100,
        height: 100,
        image_urls: { large: 'https://example.com/anchor-direct.jpg' },
      },
    });
    const openURL = jest
      .spyOn(Linking, 'openURL')
      .mockResolvedValue(undefined);
    let instance;

    await act(async () => {
      instance = renderer.create(
        <NovelViewer
          novelId={1}
          items={[
            "<a href='https://example.com'><px-image data-illust-id='24095674'></px-image></a>",
          ]}
          index={0}
          fontSize={16}
          lineHeight={1.6}
          onIndexChange={() => {}}
          onPressPageLink={() => {}}
          openModal={() => {}}
        />,
      );
      await flushPromises();
    });

    const inlineImage = findHostNodeByAccessibilityLabel(
      instance.root,
      'novel-inline-image-24095674',
      'Image',
    );
    const linkPressTarget = findPressTarget(inlineImage);

    expect(linkPressTarget).not.toBeNull();

    act(() => {
      linkPressTarget.props.onPress();
    });

    expect(openURL).toHaveBeenCalledWith('https://example.com');
  });

  it('preserves jump presses when the tap starts from the inline image fallback itself', async () => {
    mockIllustDetail.mockResolvedValueOnce({ illust: {} });
    const onPressPageLink = jest.fn();
    let instance;

    await act(async () => {
      instance = renderer.create(
        <NovelViewer
          novelId={1}
          items={[
            "<jump page='2'><px-image data-illust-id='24095674'></px-image></jump>",
          ]}
          index={0}
          fontSize={16}
          lineHeight={1.6}
          onIndexChange={() => {}}
          onPressPageLink={onPressPageLink}
          openModal={() => {}}
        />,
      );
      await flushPromises();
    });

    const fallback = findHostNodeByAccessibilityLabel(
      instance.root,
      'novel-inline-image-24095674',
      'Text',
    );
    const jumpPressTarget = findPressTarget(fallback);

    expect(fallback.props.children).toBe(
      'Image unavailable (illust detail has no usable url)',
    );
    expect(jumpPressTarget).not.toBeNull();

    act(() => {
      jumpPressTarget.props.onPress();
    });

    expect(onPressPageLink).toHaveBeenCalledWith('2');
  });

  it('keeps chapter text and inline images in the same text flow container', async () => {
    let instance;

    await act(async () => {
      instance = renderer.create(
        <NovelViewer
          novelId={1}
          items={[
            "<chapter>before<px-image data-illust-id='24095674'></px-image>after</chapter>",
          ]}
          index={0}
          fontSize={16}
          lineHeight={1.6}
          onIndexChange={() => {}}
          onPressPageLink={() => {}}
          openModal={() => {}}
        />,
      );
      await flushPromises();
    });

    const inlineImage = findHostNodeByAccessibilityLabel(
      instance.root,
      'novel-inline-image-24095674',
      'Text',
    );
    const inlineTextContainer = findAncestor(
      inlineImage,
      (node) =>
        node.type === 'Text' &&
        subtreeContainsText(node, 'before') &&
        subtreeContainsText(node, 'after'),
    );

    expect(inlineTextContainer).not.toBeNull();
  });

  it('splits top-level px-image tags into dedicated virtualized blocks while keeping nested images inline', () => {
    const html =
      "intro<px-image data-illust-id='111' data-image-kind='uploadedimage'></px-image>" +
      "middle<a href='https://example.com'><px-image data-illust-id='222'></px-image></a>" +
      "<px-image data-illust-id='333' data-image-kind='pixivimage' data-page-number='2'></px-image>outro";

    const blocks = splitHtmlIntoBlocks(html);

    expect(blocks.map((b) => b.type)).toEqual([
      'html',
      'image',
      'html',
      'image',
      'html',
    ]);
    expect(blocks[0].value).toBe('intro');
    expect(blocks[1]).toMatchObject({
      type: 'image',
      imageId: '111',
      imageKind: 'uploadedimage',
      pageNumber: null,
    });
    expect(blocks[2].value).toContain("data-illust-id='222'");
    expect(blocks[3]).toMatchObject({
      type: 'image',
      imageId: '333',
      imageKind: 'pixivimage',
      pageNumber: 2,
    });
    expect(blocks[4].value).toBe('outro');
  });

  describe('long text split into rows', () => {
    // Each top-level node of each row starts on a new line, as HtmlView stacks
    // them in a View.
    const getRenderedLines = (htmlRows) =>
      htmlRows
        .join('<row>')
        .match(/<chapter>[^<]*<\/chapter>|<jump[^>]*>[^<]*<\/jump>|[^<>]+/g)
        .filter((node) => node !== 'row')
        .join('\n')
        .split('\n');
    const getRows = (html) => splitHtmlIntoBlocks(html).map((b) => b.value);

    it('only breaks lines where the author did', () => {
      const line = 'ゆっくりと門の前まで歩き、窓の外を振り返った。';
      const html = Array.from(
        { length: 300 },
        (_, i) =>
          `${i}${line.repeat(1 + (i % 5))}${'\n'.repeat(1 + (i % 3))}${
            i % 40 === 7 ? `<chapter>第${i}章</chapter>\n` : ''
          }${i % 40 === 9 ? `<jump page=2>2ページへ</jump>${line}\n` : ''}`,
      ).join('');
      const rows = getRows(html);

      expect(rows.length).toBeGreaterThan(10);
      expect(rows.every((row) => row.length <= 1500)).toBe(true);
      expect(getRenderedLines(rows)).toEqual(getRenderedLines([html]));
    });

    it('lets a line longer than a row run on to its own end', () => {
      const intro = 'あ'.repeat(200);
      const longLine = 'い'.repeat(2000);
      expect(getRows(`${intro}\n${longLine}\n${intro}`)).toEqual([
        intro,
        longLine,
        intro,
      ]);
      expect(getRows(`<chapter>一</chapter>${longLine}\n${intro}`)).toEqual([
        '<chapter>一</chapter>',
        longLine,
        intro,
      ]);
    });

    it('keeps blank lines, however many there are', () => {
      [
        `${'あ'.repeat(1499)}\n\n\n${'い'.repeat(100)}`,
        `${'あ'.repeat(1500)}\n<chapter>一</chapter>`,
        `\n\n${'あ'.repeat(2000)}\n<chapter>一</chapter>`,
        `あ${'\n'.repeat(5000)}い`,
      ].forEach((html) => {
        const rows = getRows(html);
        expect(rows.length).toBeGreaterThan(1);
        expect(getRenderedLines(rows)).toEqual(getRenderedLines([html]));
      });
    });

    it('bounds text without any newline and never cuts an emoji in half', () => {
      ['', 'a'].forEach((prefix) => {
        const html = `${prefix}${'😀'.repeat(4000)}`;
        const rows = getRows(html);
        expect(rows.join('')).toBe(html);
        rows.forEach((row) => {
          expect(row.length).toBeLessThanOrEqual(3000);
          expect(encodeURIComponent(row)).toBeTruthy();
        });

        const linkRows = getRows(`<jump page=2>${html}</jump>`);
        expect(linkRows.length).toBeGreaterThan(1);
        linkRows.forEach((row) => {
          expect(row).toMatch(/^<jump page=2>[^<]+<\/jump>$/);
          expect(row.length).toBeLessThanOrEqual(3000);
          expect(encodeURIComponent(row)).toBeTruthy();
        });
      });
    });
  });

  it('renders page content inside a virtualized FlatList and caps lazyPreloadDistance to 1', async () => {
    const { FlatList } = require('react-native');
    let instance;
    await act(async () => {
      instance = renderer.create(
        <NovelViewer
          novelId={1}
          items={["before<px-image data-illust-id='24095674'></px-image>after"]}
          index={0}
          fontSize={16}
          lineHeight={1.6}
          onIndexChange={() => {}}
          onPressPageLink={() => {}}
          openModal={() => {}}
        />,
      );
      await flushPromises();
    });

    const flatList = instance.root.findByType(FlatList);
    expect(flatList.props.windowSize).toBe(5);
    expect(flatList.props.data).toHaveLength(3);
  });

  it('includes unrendered virtualized tail height in scroll percentage instead of sticking near 98%', async () => {
    const { FlatList } = require('react-native');
    const longPage = Array.from(
      { length: 20 },
      (_, idx) =>
        `${'文'.repeat(400)}<px-image data-illust-id='${1000 + idx}' data-image-kind='uploadedimage'></px-image>`,
    ).join('');

    let instance;
    await act(async () => {
      instance = renderer.create(
        <NovelViewer
          novelId={1}
          items={[longPage]}
          embeddedImages={{}}
          index={0}
          fontSize={16}
          lineHeight={1.6}
          onIndexChange={() => {}}
          onPressPageLink={() => {}}
          openModal={() => {}}
        />,
      );
      await flushPromises();
    });

    const flatList = instance.root.findByType(FlatList);
    expect(flatList.props.data.length).toBeGreaterThan(20);
    expect(
      estimateBlockHeight(flatList.props.data[0], {
        fontSize: 16,
        lineHeight: 1.6,
        maxWidth: 340,
      }),
    ).toBeGreaterThan(100);

    // Simulate viewport=800, only first 8 blocks materialized (contentHeight=3000), scrolled to y=2150
    await act(async () => {
      flatList.props.onLayout({ nativeEvent: { layout: { height: 800 } } });
      flatList.props.onContentSizeChange(360, 3000);
      flatList.props.onScroll({ nativeEvent: { contentOffset: { y: 2150 } } });
    });

    const pctTextNode = instance.root.find(
      (node) =>
        node.type === 'Text' &&
        Array.isArray(node.props.children) &&
        node.props.children[1] === '%',
    );
    const pctValue = parseFloat(pctTextNode.props.children[0]);
    expect(pctValue).toBeGreaterThan(0);
    expect(pctValue).toBeLessThan(50);
    // Scrolling arms the scroll-indicator hide timer; unmount clears it so it
    // cannot fire after the Jest environment is torn down.
    act(() => instance.unmount());
  });

  it('shows a fixed pass-through badge and a localized page slider only in the active menu', async () => {
    const { FlatList, StyleSheet } = require('react-native');
    let instance;
    await act(async () => {
      instance = renderer.create(
        <NovelViewer
          novelId={1}
          menuOpen={false}
          sliderSide="left"
          sliderPercentageSide="left"
          items={['hello novel']}
          index={0}
          fontSize={16}
          lineHeight={1.6}
          onIndexChange={() => {}}
          onPressPageLink={() => {}}
          onToggleHeader={jest.fn()}
          i18n={{
            novelAdjustPagePosition: 'Adjust this page',
            novelShowReadingMenu: 'Show menu',
            novelHideReadingMenu: 'Hide menu',
            novelReadingProgress: 'Book progress',
            novelPagePosition: 'Page position',
          }}
        />,
      );
      await flushPromises();
    });
    act(() => {
      const { onLayout, onContentSizeChange } =
        instance.root.findByType(FlatList).props;
      onLayout({ nativeEvent: { layout: { height: 800 } } });
      onContentSizeChange(360, 3000);
    });
    const host = (id) => instance.root.findAll(n => typeof n.type === 'string' && n.props.testID === id);
    expect(host('novel-progress-slider')).toHaveLength(0);
    const badge = host('novel-progress-label')[0];
    expect(badge.props.pointerEvents).toBe('none');
    expect(badge.props.accessibilityActions).toEqual([{ name: 'activate', label: 'Show menu' }]);
    act(() => badge.props.onAccessibilityAction({ nativeEvent: { actionName: 'activate' } }));
    expect(instance.root.findByType(NovelViewer).props.onToggleHeader).toHaveBeenCalledTimes(1);
    expect(StyleSheet.flatten(host('novel-progress-label')[0].props.style).right).toBe(14);
    const oldProps = instance.root.findByType(NovelViewer).props;
    act(() => instance.update(<NovelViewer {...oldProps} menuOpen />));
    const [rail] = host('novel-progress-slider');
    expect(rail.props.accessibilityRole).toBe('adjustable');
    expect(rail.props.accessibilityHint).toBe('Adjust this page');
    expect(rail.props.accessibilityValue).toMatchObject({ min: 0, max: 100, now: 0 });
    expect(host('novel-progress-label')[0].props.accessibilityActions[0].label).toBe('Hide menu');
    expect(StyleSheet.flatten(rail.props.style).left).toBe(0);
    expect(rail.props.onResponderTerminate).toBe(rail.props.onResponderRelease);
    expect(host('novel-progress-label')).toHaveLength(1);
    act(() => instance.update(<NovelViewer {...oldProps} />));
    expect(host('novel-progress-slider')).toHaveLength(0);
    act(() => instance.unmount());
  });

  it('only dismisses on body drag once; RTL page percentages follow reading order', async () => {
    const { FlatList } = require('react-native');
    const onHideMenu = jest.fn();
    const onToggleHeader = jest.fn();
    let tree;
    await act(async () => {
      tree = renderer.create(<NovelViewer novelId={1} items={['a', 'b', 'c']} index={0}
        fontSize={16} lineHeight={1.6} rightToLeft menuOpen onHideMenu={onHideMenu}
        onToggleHeader={onToggleHeader} />);
    });
    const list = tree.root.findByType(FlatList);
    act(() => {
      list.props.onLayout({ nativeEvent: { layout: { height: 600 } } });
      list.props.onContentSizeChange(360, 1600);
      list.props.onTouchStart({ nativeEvent: { pageX: 2, pageY: 5 } });
      list.props.onScrollBeginDrag({ nativeEvent: {} });
      list.props.onTouchEnd({ nativeEvent: { pageX: 2, pageY: 5 } });
    });
    expect(onHideMenu).toHaveBeenCalledTimes(1);
    expect(onToggleHeader).not.toHaveBeenCalled();
    const label = tree.root.find(n => typeof n.type === 'string' && n.props.testID === 'novel-progress-label');
    expect(label.props.accessibilityLabel).toBe('66.7%');
    const active = tree.root.findByType(NovelViewer).instance;
    const other = active.renderScene({ route: active.state.routes[1] });
    expect(other.props.menuOpen).toBe(false);
    expect(other.props.onToggleHeader).toBeUndefined();
    const rail = tree.root.find(n => typeof n.type === 'string' && n.props.testID === 'novel-progress-slider');
    expect(rail.props.accessibilityValue).toMatchObject({ min: 0, max: 100, now: 0 });
    expect(rail.props.accessibilityValue.text).toContain('66.7%');
    act(() => {
      list.props.onScroll({ nativeEvent: { contentOffset: { y: 500 } } });
    });
    expect(rail.props.accessibilityValue.now).toBe(50);
    expect(rail.props.accessibilityValue.text).toContain('83.3%');
    const page = tree.root.find(n => n.instance && typeof n.instance.getModalTrackHeight === 'function').instance;
    const priorRef = page.listRef.current;
    page.listRef.current = { scrollToOffset: jest.fn() };
    act(() => rail.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    expect(rail.props.accessibilityValue.now).toBe(55);
    expect(rail.props.accessibilityValue.text).toContain('85.0%');
    page.listRef.current = priorRef;
    act(() => tree.unmount());
  });

  it('toggles header on short tap inside page body but ignores scroll drags', async () => {
    const { FlatList } = require('react-native');
    const onToggleHeader = jest.fn();
    let instance;
    await act(async () => {
      instance = renderer.create(
        <NovelViewer
          novelId={1}
          items={['hello novel']}
          index={0}
          fontSize={16}
          lineHeight={1.6}
          onIndexChange={() => {}}
          onPressPageLink={() => {}}
          onToggleHeader={onToggleHeader}
          openModal={() => {}}
        />,
      );
      await flushPromises();
    });

    const flatList = instance.root.findByType(FlatList);
    // Short tap -> toggles header
    act(() => {
      flatList.props.onTouchStart({ nativeEvent: { pageX: 150, pageY: 300 } });
      flatList.props.onTouchEnd({ nativeEvent: { pageX: 152, pageY: 301 } });
    });
    expect(onToggleHeader).toHaveBeenCalledTimes(1);

    // Scroll drag -> does NOT toggle header
    act(() => {
      flatList.props.onTouchStart({ nativeEvent: { pageX: 150, pageY: 300 } });
      flatList.props.onTouchEnd({ nativeEvent: { pageX: 150, pageY: 220 } });
    });
    expect(onToggleHeader).toHaveBeenCalledTimes(1);
  });

  it('updates NovelInlineImage maxWidth when windowWidth prop changes (fold/rotate)', async () => {
    let instance;
    await act(async () => {
      instance = renderer.create(
        <NovelViewer
          novelId={1}
          items={["before<px-image data-illust-id='24095674'></px-image>after"]}
          index={0}
          fontSize={16}
          lineHeight={1.6}
          windowWidth={400}
          onIndexChange={() => {}}
          onPressPageLink={() => {}}
          openModal={() => {}}
        />,
      );
      await flushPromises();
    });

    let inlineImage = instance.root.findByType(
      require('../../src/components/NovelInlineImage').default,
    );
    expect(inlineImage.props.maxWidth).toBe(380);

    await act(async () => {
      instance.update(
        <NovelViewer
          novelId={1}
          items={["before<px-image data-illust-id='24095674'></px-image>after"]}
          index={0}
          fontSize={16}
          lineHeight={1.6}
          windowWidth={800}
          onIndexChange={() => {}}
          onPressPageLink={() => {}}
          openModal={() => {}}
        />,
      );
      await flushPromises();
    });

    inlineImage = instance.root.findByType(
      require('../../src/components/NovelInlineImage').default,
    );
    expect(inlineImage.props.maxWidth).toBe(780);
    instance.unmount();
  });

  it('prefetches metadata for up to 3 upcoming pixivimage blocks ahead and marks chapter images inline', async () => {
    const htmlWithFiveImages = [
      "<chapter>ch<px-image data-illust-id='9000' data-image-kind='pixivimage'></px-image></chapter>",
      "<px-image data-illust-id='9001' data-image-kind='pixivimage'></px-image>",
      "<px-image data-illust-id='9002' data-image-kind='pixivimage'></px-image>",
      "<px-image data-illust-id='9003' data-image-kind='pixivimage'></px-image>",
      "<px-image data-illust-id='9004' data-image-kind='pixivimage'></px-image>",
    ].join('text');

    let instance;
    await act(async () => {
      instance = renderer.create(
        <NovelViewer
          novelId={1}
          items={[htmlWithFiveImages]}
          index={0}
          fontSize={16}
          lineHeight={1.6}
          onIndexChange={() => {}}
          onPressPageLink={() => {}}
          openModal={() => {}}
        />,
      );
      await flushPromises();
    });

    const calledIds = mockIllustDetail.mock.calls.map((args) => String(args[0]));
    expect(calledIds).toContain('9001');
    expect(calledIds).toContain('9002');
    expect(calledIds).toContain('9003');
    // Check inline prop on chapter image
    const inlineImages = instance.root.findAllByType(
      require('../../src/components/NovelInlineImage').default,
    );
    const chapterInline = inlineImages.find(
      (n) => String(n.props.imageId) === '9000',
    );
    expect(chapterInline.props.inline).toBe(true);
    instance.unmount();
  });
});

describe('NovelViewer custom scroll indicator (virtualized FlatList)', () => {
  const { FlatList, StyleSheet } = require('react-native');
  // >20 blocks, so only INITIAL_NUM_TO_RENDER (10) materialize while timers are
  // frozen and the estimated unrendered tail is non-zero.
  const longVirtualPage = Array.from(
    { length: 20 },
    (_, idx) =>
      `${'文'.repeat(400)}<px-image data-illust-id='${
        1000 + idx
      }' data-image-kind='uploadedimage'></px-image>`,
  ).join('');
  const CONTAINER_HEIGHT = 600;
  const MATERIALIZED_HEIGHT = 3000;
  const TRACK_HEIGHT = CONTAINER_HEIGHT - 16;

  beforeEach(() => {
    jest.useFakeTimers();
    mockIllustDetail.mockReset();
    mockIllustDetail.mockResolvedValue({ illust: {} });
    clearNovelInlineImageCache();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const mount = (props = {}) => {
    let instance;
    act(() => {
      instance = renderer.create(
        <NovelViewer
          novelId={1}
          items={[longVirtualPage]}
          embeddedImages={{}}
          index={0}
          fontSize={16}
          lineHeight={1.6}
          windowWidth={360}
          windowHeight={640}
          onIndexChange={() => {}}
          onPressPageLink={() => {}}
          openModal={() => {}}
          {...props}
        />,
      );
    });
    const flatList = instance.root.findByType(FlatList);
    const page = instance.root.find(
      (n) => n.instance && typeof n.instance.getScrollable === 'function',
    ).instance;
    return { instance, flatList, page };
  };

  const layout = (
    flatList,
    containerHeight = CONTAINER_HEIGHT,
    contentHeight = MATERIALIZED_HEIGHT,
  ) => {
    act(() => {
      flatList.props.onLayout({
        nativeEvent: { layout: { height: containerHeight } },
      });
      flatList.props.onContentSizeChange(360, contentHeight);
    });
  };

  const scrollTo = (flatList, y) => {
    act(() => {
      flatList.props.onScroll({ nativeEvent: { contentOffset: { y } } });
    });
  };

  const advance = (ms) => {
    act(() => {
      jest.advanceTimersByTime(ms);
    });
  };

  const findHosts = (instance, testID) =>
    instance.root.findAll(
      (n) => typeof n.type === 'string' && n.props.testID === testID,
    );
  const isIndicatorShown = (instance) =>
    findHosts(instance, 'novel-scroll-indicator').length === 1;
  const getThumbStyle = (instance) =>
    StyleSheet.flatten(
      findHosts(instance, 'novel-scroll-indicator-thumb')[0].props.style,
    );

  it('hides the native FlatList scrollbar and places the thumb at 30% of the estimated total height instead of pinning to the bottom', () => {
    const { instance, flatList, page } = mount();
    expect(flatList.props.showsVerticalScrollIndicator).toBe(false);
    layout(flatList);

    const effectiveHeight = page.getEffectiveContentHeight();
    // Unrendered virtualized tail must be counted, otherwise 30% of the
    // materialized content would already read as near-bottom.
    expect(effectiveHeight).toBeGreaterThan(MATERIALIZED_HEIGHT);
    const scrollable = page.getScrollable();
    expect(scrollable).toBe(effectiveHeight - CONTAINER_HEIGHT);

    // Initially hidden: no scroll yet.
    expect(isIndicatorShown(instance)).toBe(false);

    scrollTo(flatList, scrollable * 0.3);
    expect(isIndicatorShown(instance)).toBe(true);

    const thumb = getThumbStyle(instance);
    const expectedHeight = Math.max(
      28,
      (CONTAINER_HEIGHT / effectiveHeight) * TRACK_HEIGHT,
    );
    expect(thumb.height).toBeCloseTo(expectedHeight, 3);
    const maxThumbTop = TRACK_HEIGHT - thumb.height;
    expect(thumb.top).toBeCloseTo(maxThumbTop * 0.3, 3);

    // The same offset measured against materialized height only would put
    // the thumb much further down; make sure we are not doing that.
    const naiveRatio = Math.min(
      1,
      (scrollable * 0.3) / (MATERIALIZED_HEIGHT - CONTAINER_HEIGHT),
    );
    expect(thumb.top).toBeLessThan(maxThumbTop * naiveRatio - 1);
    act(() => instance.unmount());
  });

  it('never intercepts touches and follows the slider side', () => {
    const right = mount();
    layout(right.flatList);
    scrollTo(right.flatList, 100);
    const [rightTrack] = findHosts(right.instance, 'novel-scroll-indicator');
    expect(rightTrack.props.pointerEvents).toBe('none');
    const rightStyle = StyleSheet.flatten(rightTrack.props.style);
    expect(rightStyle.right).toBe(3);
    expect(rightStyle.left).toBeUndefined();
    act(() => right.instance.unmount());

    const left = mount({ sliderSide: 'left' });
    layout(left.flatList);
    scrollTo(left.flatList, 100);
    const leftStyle = StyleSheet.flatten(
      findHosts(left.instance, 'novel-scroll-indicator')[0].props.style,
    );
    expect(leftStyle.left).toBe(3);
    expect(leftStyle.right).toBeUndefined();
    act(() => left.instance.unmount());
  });

  it('fades out after the idle delay once scrolling stops', () => {
    const { instance, flatList } = mount();
    layout(flatList);
    scrollTo(flatList, 200);
    expect(isIndicatorShown(instance)).toBe(true);

    advance(SCROLL_INDICATOR_HIDE_DELAY - 1);
    expect(isIndicatorShown(instance)).toBe(true);

    advance(1 + SCROLL_INDICATOR_FADE_DURATION + 100);
    expect(isIndicatorShown(instance)).toBe(false);
    act(() => instance.unmount());
  });

  it('debounces rapid scrolling: every scroll re-arms one hide timer', () => {
    const { instance, flatList } = mount();
    layout(flatList);
    for (let i = 1; i <= 5; i += 1) {
      scrollTo(flatList, i * 100);
      advance(SCROLL_INDICATOR_HIDE_DELAY - 200);
    }
    expect(isIndicatorShown(instance)).toBe(true);

    advance(200 + SCROLL_INDICATOR_FADE_DURATION + 100);
    expect(isIndicatorShown(instance)).toBe(false);
    act(() => instance.unmount());
  });

  it('a scroll arriving mid-fade cancels the fade and keeps the indicator', () => {
    const { instance, flatList } = mount();
    layout(flatList);
    scrollTo(flatList, 200);
    advance(SCROLL_INDICATOR_HIDE_DELAY + SCROLL_INDICATOR_FADE_DURATION / 2);

    // Same offset => no geometry change, so only the `finished` guard in the
    // fade callback keeps the indicator from being hidden by the stopped fade.
    scrollTo(flatList, 200);
    // The interrupted fade would have finished here; it must not hide.
    advance(SCROLL_INDICATOR_FADE_DURATION + 50);
    expect(isIndicatorShown(instance)).toBe(true);

    advance(SCROLL_INDICATOR_HIDE_DELAY + SCROLL_INDICATOR_FADE_DURATION + 100);
    expect(isIndicatorShown(instance)).toBe(false);
    act(() => instance.unmount());
  });

  it('stays visible while a finger is dragging even without scroll events, then fades after release', () => {
    const { instance, flatList } = mount();
    layout(flatList);
    act(() => {
      flatList.props.onScrollBeginDrag({ nativeEvent: {} });
    });
    scrollTo(flatList, 150);
    advance(SCROLL_INDICATOR_HIDE_DELAY * 4);
    expect(isIndicatorShown(instance)).toBe(true);

    act(() => {
      flatList.props.onScrollEndDrag({ nativeEvent: {} });
    });
    advance(SCROLL_INDICATOR_HIDE_DELAY + SCROLL_INDICATOR_FADE_DURATION + 100);
    expect(isIndicatorShown(instance)).toBe(false);

    // Momentum end also releases the hold (safety net if end-drag is lost).
    act(() => {
      flatList.props.onScrollBeginDrag({ nativeEvent: {} });
    });
    scrollTo(flatList, 300);
    act(() => {
      flatList.props.onMomentumScrollEnd({ nativeEvent: {} });
    });
    advance(SCROLL_INDICATOR_HIDE_DELAY + SCROLL_INDICATOR_FADE_DURATION + 100);
    expect(isIndicatorShown(instance)).toBe(false);
    act(() => instance.unmount());
  });

  it('clamps iOS bounce (negative offset) to the top and overscroll to the bottom', () => {
    const { instance, flatList, page } = mount();
    layout(flatList);

    scrollTo(flatList, -80);
    expect(getThumbStyle(instance).top).toBe(0);

    scrollTo(flatList, page.getScrollable() + 500);
    const thumb = getThumbStyle(instance);
    expect(thumb.top).toBeCloseTo(TRACK_HEIGHT - thumb.height, 5);
    expect(thumb.top + thumb.height).toBeLessThanOrEqual(TRACK_HEIGHT);
    act(() => instance.unmount());
  });

  it('shows nothing when content fits in the viewport', () => {
    const { instance, flatList, page } = mount({ items: ['hello novel'] });
    layout(flatList, CONTAINER_HEIGHT, 300);
    expect(page.getScrollable()).toBe(0);
    scrollTo(flatList, 0);
    expect(isIndicatorShown(instance)).toBe(false);
    act(() => instance.unmount());
  });

  it('hides immediately when content shrinks below the viewport while visible', () => {
    const { instance, flatList } = mount({ items: ['hello novel'] });
    layout(flatList, CONTAINER_HEIGHT, 2000);
    scrollTo(flatList, 300);
    expect(isIndicatorShown(instance)).toBe(true);
    layout(flatList, CONTAINER_HEIGHT, 300);
    expect(isIndicatorShown(instance)).toBe(false);
    act(() => instance.unmount());
  });

  it('clears the pending hide timer and running fade on unmount (no setState afterwards)', () => {
    const getIndicator = (instance) =>
      instance.root.find(
        (n) => n.instance && typeof n.instance.setDragging === 'function',
      ).instance;

    const pending = mount();
    layout(pending.flatList);
    scrollTo(pending.flatList, 200);
    const pendingIndicator = getIndicator(pending.instance);
    expect(pendingIndicator.hideTimer).not.toBeNull();
    const pendingSetState = jest.spyOn(pendingIndicator, 'setState');
    act(() => pending.instance.unmount());
    expect(pendingIndicator.hideTimer).toBeNull();

    const fading = mount();
    layout(fading.flatList);
    scrollTo(fading.flatList, 200);
    // Hide timer fired, fade animation now running.
    advance(SCROLL_INDICATOR_HIDE_DELAY + 10);
    const fadingIndicator = getIndicator(fading.instance);
    expect(fadingIndicator.fadeAnimation).not.toBeNull();
    const fadingSetState = jest.spyOn(fadingIndicator, 'setState');
    act(() => fading.instance.unmount());
    expect(fadingIndicator.fadeAnimation).toBeNull();

    act(() => {
      jest.runAllTimers();
    });
    expect(pendingSetState).not.toHaveBeenCalled();
    expect(fadingSetState).not.toHaveBeenCalled();
  });

  it('thumb colour keeps >=3:1 contrast on light and dark reading backgrounds', () => {
    const { instance, flatList } = mount();
    layout(flatList);
    scrollTo(flatList, 200);
    const { backgroundColor } = getThumbStyle(instance);
    const toRgba = (color) => {
      const rgba = color.match(/rgba?\(([^)]+)\)/);
      if (rgba) {
        const [r, g, b, a = '1'] = rgba[1].split(',').map((v) => +v.trim());
        return { r, g, b, a: +a };
      }
      const hex = color.replace('#', '');
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: 1,
      };
    };
    const lum = ({ r, g, b }) => {
      const lin = (c) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    };
    const thumb = toRgba(backgroundColor);
    // MD2 light / dark `colors.background` used by NovelReader.
    ['#f6f6f6', '#121212'].forEach((bgColor) => {
      const bg = toRgba(bgColor);
      const blended = {
        r: thumb.r * thumb.a + bg.r * (1 - thumb.a),
        g: thumb.g * thumb.a + bg.g * (1 - thumb.a),
        b: thumb.b * thumb.a + bg.b * (1 - thumb.a),
      };
      const [hi, lo] = [lum(blended), lum(bg)].sort((x, y) => y - x);
      expect((hi + 0.05) / (lo + 0.05)).toBeGreaterThanOrEqual(3);
    });
    act(() => instance.unmount());
  });

  it('publishes a short page only after the active text row and content are measured', async () => {
    const onMeasuredProgress = jest.fn();
    const { instance, flatList, page } = mount({
      items: ['short text fixture'], onMeasuredProgress,
    });
    layout(flatList, 600, 90);
    await act(async () => { await Promise.resolve(); });
    expect(onMeasuredProgress).not.toHaveBeenCalled();
    await act(async () => {
      page.handleBlockLayout(0, { y: 10, height: 24 });
      await Promise.resolve();
    });
    expect(onMeasuredProgress).toHaveBeenCalledWith(0, { ratio: 1, measured: true, end: true });
    expect(page.getRatio()).toBe(1);
    act(() => instance.unmount());
  });

  it('never completes an image placeholder and remeasures it after the active layout grows', async () => {
    const onMeasuredProgress = jest.fn();
    const { instance, page } = mount({
      items: ["text<px-image data-illust-id='7'></px-image>"],
      onMeasuredProgress,
    });
    expect(page.props.blocks.some((block) => block.type === 'image')).toBe(true);
    const anchor = { block: 0, offset: 500 / 970 };
    Object.assign(page, {
      anchor, reportedPosition: anchor, scrollY: 500,
      requestedScrollY: null, openCommands: null,
      containerHeight: 500, contentHeight: 1000,
      isAnchorReached: true, isPlaceSeen: true,
      blockLayouts: [
        { y: 0, height: 970, isMounted: true },
        { y: 970, height: 30, isMounted: true },
      ],
      activeMeasurementPending: true,
    });
    // Match the confirmed semantic anchor to precisely Y=500.
    expect(page.getMeasuredProgress()).toEqual({ ratio: 1, end: false, measured: false });
    act(() => page.reportMeasuredPage());
    expect(onMeasuredProgress).toHaveBeenLastCalledWith(0,
      { ratio: 1, end: false, measured: false });
    await act(async () => {
      page.handleBlockLayout(1, { y: 970, height: 830 });
      page.handleContentSizeChange(360, 1800);
      await Promise.resolve();
    });
    const enlarged = onMeasuredProgress.mock.calls.at(-1)[1];
    expect(enlarged.ratio).toBeCloseTo(500 / 1300);
    expect(enlarged.end).toBe(false);
    expect(enlarged.measured).toBe(false);
    expect(page.reportedPosition).toBe(anchor);
    act(() => instance.unmount());
  });

  it('recognizes inline pictures inside protected HTML wrappers as unverified geometry', () => {
    const { instance, page } = mount({
      items: ["<chapter>before<px-image data-illust-id='7'></px-image></chapter>"],
    });
    expect(page.props.blocks.every((block) => block.type === 'html')).toBe(true);
    expect(page.hasUnverifiedImageGeometry()).toBe(true);
    act(() => instance.unmount());
  });

  it('computeScrollIndicatorThumb handles degenerate geometry', () => {
    // Not scrollable / empty / unmeasured.
    expect(
      computeScrollIndicatorThumb({
        scrollable: 5,
        ratio: 0.5,
        containerHeight: 600,
        effectiveContentHeight: 605,
      }),
    ).toBeNull();
    expect(
      computeScrollIndicatorThumb({
        scrollable: 100,
        ratio: 0.5,
        containerHeight: 600,
        effectiveContentHeight: 0,
      }),
    ).toBeNull();
    expect(
      computeScrollIndicatorThumb({
        scrollable: 100,
        ratio: 0.5,
        containerHeight: 0,
        effectiveContentHeight: 700,
      }),
    ).toBeNull();
    expect(
      computeScrollIndicatorThumb({
        scrollable: NaN,
        ratio: 0.5,
        containerHeight: 600,
        effectiveContentHeight: 700,
      }),
    ).toBeNull();

    // Tiny viewport (split screen): thumb never exceeds the track.
    const tiny = computeScrollIndicatorThumb({
      scrollable: 1000,
      ratio: 1,
      containerHeight: 30,
      effectiveContentHeight: 1030,
    });
    expect(tiny.trackHeight).toBe(14);
    expect(tiny.thumbHeight).toBe(14);
    expect(tiny.thumbTop).toBe(0);

    // Very long content: minimum thumb height, ratio clamped and NaN-safe.
    const long = {
      scrollable: 100000,
      containerHeight: 600,
      effectiveContentHeight: 100600,
    };
    const atEnd = computeScrollIndicatorThumb({ ...long, ratio: 2 });
    expect(atEnd.thumbHeight).toBe(28);
    expect(atEnd.thumbTop).toBe(TRACK_HEIGHT - 28);
    expect(computeScrollIndicatorThumb({ ...long, ratio: -1 }).thumbTop).toBe(
      0,
    );
    expect(computeScrollIndicatorThumb({ ...long, ratio: NaN }).thumbTop).toBe(
      0,
    );

    // Short-but-scrollable content: proportional, capped at the track.
    const proportional = computeScrollIndicatorThumb({
      scrollable: 600,
      ratio: 0.5,
      containerHeight: 600,
      effectiveContentHeight: 1200,
    });
    expect(proportional.thumbHeight).toBeCloseTo(TRACK_HEIGHT / 2, 5);
    expect(proportional.thumbTop).toBeCloseTo(
      (TRACK_HEIGHT - TRACK_HEIGHT / 2) / 2,
      5,
    );
  });
});
