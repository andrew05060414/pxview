import React, { Component, PureComponent } from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  Linking,
  Dimensions,
  Platform,
  Animated,
  AppState,
  Pressable,
  ScrollView,
} from 'react-native';
import HtmlView from 'react-native-htmlview';
import { decodeHTML } from 'entities';
import { Text } from 'react-native-paper';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { NavigationContext } from '@react-navigation/native';
import BottomInset from './BottomInset';
import Loader from './Loader';
import PXTabView from './PXTabView';
import NovelInlineImage, {
  hasOpenIllustDetailRequests,
  prefetchIllustDetail,
} from './NovelInlineImage';
import {
  computeConstrainedImageHeight,
  findEmbeddedImageById,
  resolveEmbeddedImageAspectRatio,
} from '../common/helpers/novelInlineImage';
import {
  findPositionAt,
  isTopOfPage,
  limitPosition,
} from '../common/helpers/novelReadingPosition';
import { MODAL_TYPES } from '../common/constants';

// The offsets of the ScrollCommandFence. So many that none is used again while
// an old event with it can still arrive.
const FENCE_STEP = 10;
const FENCE_HEIGHT = 100000;

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    padding: 10,
    paddingBottom: 36,
  },
  list: {
    flex: 1,
  },
  hidden: {
    opacity: 0,
  },
  novelChapter: {
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 10,
  },
  pageLink: {
    fontWeight: '500',
    color: '#007AFF',
  },
  percentPill: {
    position: 'absolute',
    backgroundColor: 'rgba(30,30,30,0.45)',
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 14,
    zIndex: 80,
  },
  percentPillText: {
    color: '#fff',
    fontSize: 11,
  },
  fence: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
  },
  fenceContent: {
    width: 1,
    height: FENCE_HEIGHT,
  },
  scrollIndicatorTrack: {
    position: 'absolute',
    top: 8,
    bottom: 8,
    width: 4,
    zIndex: 70,
  },
  scrollIndicatorThumb: {
    position: 'absolute',
    left: 0,
    width: 4,
    borderRadius: 2,
    // Theme-agnostic mid grey: >=3:1 against both the light (#f6f6f6) and the
    // dark (#121212) reader backgrounds.
    backgroundColor: 'rgba(120,120,120,0.9)',
  },
});

const SCROLL_INDICATOR_INSET = 8;
const SCROLL_INDICATOR_MIN_THUMB_HEIGHT = 28;
export const SCROLL_INDICATOR_HIDE_DELAY = 1200;
export const SCROLL_INDICATOR_FADE_DURATION = 250;

// Thumb geometry for the custom scroll indicator, based on the estimated total
// content height (materialized + unrendered virtualized tail). Returns null
// when nothing should be shown.
export const computeScrollIndicatorThumb = ({
  scrollable,
  ratio,
  containerHeight,
  effectiveContentHeight,
}) => {
  const trackHeight = Math.max(
    0,
    (containerHeight || 0) - SCROLL_INDICATOR_INSET * 2,
  );
  if (
    !(scrollable > 10) ||
    !(trackHeight > 0) ||
    !(effectiveContentHeight > 0)
  ) {
    return null;
  }
  const proportionalHeight =
    (containerHeight / effectiveContentHeight) * trackHeight;
  const thumbHeight = Math.min(
    trackHeight,
    Math.max(SCROLL_INDICATOR_MIN_THUMB_HEIGHT, proportionalHeight),
  );
  const maxThumbTop = Math.max(0, trackHeight - thumbHeight);
  const safeRatio = Number.isFinite(ratio)
    ? Math.max(0, Math.min(1, ratio))
    : 0;
  return {
    trackHeight,
    thumbHeight,
    maxThumbTop,
    thumbTop: safeRatio * maxThumbTop,
  };
};

const MAX_HTML_CHUNK_LENGTH = 3000;
const VIRTUAL_TEXT_CHUNK_LENGTH = 1500;
const PROTECTED_TAGS = new Set(['a', 'chapter', 'jump', 'px-image']);
const SPLITTABLE_PROTECTED_TAGS = new Set(['a', 'chapter', 'jump']);

const getTagInfo = (token) => {
  const match = token.match(/^<\/?([a-zA-Z0-9-]+)/);
  if (!match) {
    return null;
  }

  return {
    name: match[1],
    isClosing: token[1] === '/',
  };
};

const tokenizeHtml = (html) => html.match(/<[^>]+>|[^<]+/g) || [];
const decodeHtmlText = (text = '') => decodeHTML(text);

const collectProtectedRegion = (tokens, startIndex) => {
  const openingTag = tokens[startIndex];
  const openingTagInfo = getTagInfo(openingTag);
  if (!openingTagInfo || openingTagInfo.isClosing) {
    return null;
  }

  const innerTokens = [];
  let depth = 1;

  for (let index = startIndex + 1; index < tokens.length; index += 1) {
    const token = tokens[index];
    const tagInfo = getTagInfo(token);

    if (tagInfo && tagInfo.name === openingTagInfo.name) {
      depth += tagInfo.isClosing ? -1 : 1;
      if (!depth) {
        return {
          closeTag: token,
          innerHtml: innerTokens.join(''),
          nextIndex: index,
          openTag: openingTag,
          tagName: openingTagInfo.name,
          text: `${openingTag}${innerTokens.join('')}${token}`,
        };
      }
    }

    innerTokens.push(token);
  }

  return {
    closeTag: '',
    innerHtml: innerTokens.join(''),
    nextIndex: tokens.length - 1,
    openTag: openingTag,
    tagName: openingTagInfo.name,
    text: `${openingTag}${innerTokens.join('')}`,
  };
};

// Every chunk is rendered as its own row, so a cut always shows as a line break.
// Text is therefore cut on a newline, which the row edge then replaces.
const findLineBreak = (text, maxLength) => {
  // A newline that ends the text is a blank line of its own, not a cut.
  let index = text.lastIndexOf('\n', Math.min(maxLength, text.length - 2));
  while (index > 0 && text[index - 1] === '\n') {
    index -= 1;
  }
  return index;
};

// For text whose first line does not fit in maxLength: finish that line if it
// ends within hardMaxLength, otherwise cut inside it.
const findLongLineEnd = (text, maxLength, hardMaxLength) => {
  const index = text.indexOf('\n', maxLength);
  if (index !== -1 && index <= hardMaxLength && index < text.length - 1) {
    return index;
  }
  if (text.length <= hardMaxLength) {
    return text.length;
  }
  const splitsSurrogatePair = text.codePointAt(hardMaxLength - 1) > 0xffff;
  return splitsSurrogatePair ? hardMaxLength - 1 : hardMaxLength;
};

const normalizeProtectedRegions = (html, maxLength) => {
  const tokens = tokenizeHtml(html);
  let output = '';

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const tagInfo = getTagInfo(token);

    if (tagInfo && !tagInfo.isClosing && PROTECTED_TAGS.has(tagInfo.name)) {
      const region = collectProtectedRegion(tokens, index);
      if (!region) {
        output += token;
        continue;
      }

      if (
        region.text.length > maxLength &&
        SPLITTABLE_PROTECTED_TAGS.has(region.tagName)
      ) {
        const wrapperLength = region.openTag.length + region.closeTag.length;
        const innerMaxLength = maxLength - wrapperLength;

        // 2 is the least that can hold a surrogate pair.
        if (innerMaxLength >= 2) {
          const innerChunks = chunkHtmlPreservingTags(
            region.innerHtml,
            innerMaxLength,
            innerMaxLength,
          );
          output += innerChunks
            .map((chunk) => `${region.openTag}${chunk}${region.closeTag}`)
            .join('');
        } else {
          output += region.text;
        }
      } else {
        output += region.text;
      }

      index = region.nextIndex;
      continue;
    }

    output += token;
  }

  return output;
};

export const chunkHtmlPreservingTags = (
  html,
  maxLength = MAX_HTML_CHUNK_LENGTH,
  hardMaxLength = Math.max(maxLength, MAX_HTML_CHUNK_LENGTH),
) => {
  if (!html) {
    return [];
  }

  const normalizedHtml = normalizeProtectedRegions(html, hardMaxLength);
  const tokens = tokenizeHtml(normalizedHtml);
  const chunks = [];
  let current = '';
  let protectedDepth = 0;

  const flushCurrent = () => {
    if (current) {
      chunks.push(current);
      current = '';
    }
  };

  tokens.forEach((token, tokenIndex) => {
    const tagInfo = getTagInfo(token);
    if (tagInfo) {
      const isProtectedTag = PROTECTED_TAGS.has(tagInfo.name);
      if (!tagInfo.isClosing && isProtectedTag) {
        const protectedRegion = !protectedDepth
          ? collectProtectedRegion(tokens, tokenIndex)
          : null;
        const protectedRegionLength = protectedRegion
          ? protectedRegion.text.length
          : token.length;

        if (
          !protectedDepth &&
          current.length &&
          current.length + protectedRegionLength > maxLength
        ) {
          flushCurrent();
        }
        current += token;
        protectedDepth += 1;
        return;
      }

      current += token;
      if (tagInfo.isClosing && isProtectedTag && protectedDepth > 0) {
        protectedDepth -= 1;
      }

      if (!protectedDepth && current.length >= maxLength) {
        flushCurrent();
      }
      return;
    }

    if (protectedDepth) {
      current += token;
      return;
    }

    let remaining = token;
    while (current.length + remaining.length > maxLength) {
      let cut = findLineBreak(remaining, maxLength - current.length);
      if (cut <= 0 && !current) {
        cut = findLongLineEnd(remaining, maxLength, hardMaxLength);
      }
      if (cut > 0) {
        current += remaining.slice(0, cut);
        remaining = remaining.slice(remaining[cut] === '\n' ? cut + 1 : cut);
      }
      flushCurrent();
    }
    current += remaining;
  });

  flushCurrent();
  return chunks;
};

const parseTagAttributes = (tag) => {
  const attrs = {};
  const attrPattern = /([a-zA-Z0-9_-]+)\s*=\s*(?:'([^']*)'|"([^"]*)")/g;
  let match = attrPattern.exec(tag);
  while (match) {
    attrs[match[1]] = match[2] !== undefined ? match[2] : match[3];
    match = attrPattern.exec(tag);
  }
  return attrs;
};

export const splitHtmlIntoBlocks = (
  html,
  maxTextChunkLength = VIRTUAL_TEXT_CHUNK_LENGTH,
) => {
  if (!html) {
    return [];
  }

  const tokens = tokenizeHtml(html);
  const blocks = [];
  let textBuffer = '';
  let wrapperDepth = 0;

  const flushTextBuffer = () => {
    if (!textBuffer) {
      return;
    }
    const chunks = chunkHtmlPreservingTags(textBuffer, maxTextChunkLength);
    chunks.forEach((chunk) => {
      if (chunk) {
        blocks.push({
          type: 'html',
          key: `html-${blocks.length}`,
          value: chunk,
        });
      }
    });
    textBuffer = '';
  };

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const tagInfo = getTagInfo(token);

    if (tagInfo && SPLITTABLE_PROTECTED_TAGS.has(tagInfo.name)) {
      if (!tagInfo.isClosing) {
        wrapperDepth += 1;
      } else if (wrapperDepth > 0) {
        wrapperDepth -= 1;
      }
      textBuffer += token;
      // eslint-disable-next-line no-continue
      continue;
    }

    if (
      wrapperDepth === 0 &&
      tagInfo &&
      !tagInfo.isClosing &&
      tagInfo.name === 'px-image'
    ) {
      flushTextBuffer();
      const isSelfClosing = /\/>$/.test(token);
      let openTag = token;
      if (!isSelfClosing) {
        const region = collectProtectedRegion(tokens, index);
        if (region) {
          openTag = region.openTag;
          index = region.nextIndex;
        }
      }
      const attrs = parseTagAttributes(openTag);
      const parsedPageNumber = parseInt(attrs['data-page-number'], 10);
      blocks.push({
        type: 'image',
        key: `img-${blocks.length}-${attrs['data-illust-id'] || 'unknown'}`,
        imageId: attrs['data-illust-id'],
        imageKind: attrs['data-image-kind'],
        pageNumber: Number.isNaN(parsedPageNumber) ? null : parsedPageNumber,
      });
      // eslint-disable-next-line no-continue
      continue;
    }

    textBuffer += token;
  }

  flushTextBuffer();
  return blocks;
};

// --- Modal slider constants ---
const MODAL_TRACK_WIDTH = 4;
const MODAL_THUMB_W = 28;
const MODAL_THUMB_H = 60;
const INITIAL_NUM_TO_RENDER = 10;

// --- Reading place constants ---
// The place where a page is opened can only be measured with all blocks above
// it rendered. A very long novel gets them in steps, so that the app keeps
// reacting.
const RESTORE_BATCH_SIZE = 20;
// Then the text is shown even if the place was not reached.
export const RESTORE_TIME_LIMIT = 5000;
// This long after the place is reached the list has rendered what is around it.
const LIST_CHECK_DELAY = 500;
// So many new lists may follow each other without the reader scrolling.
const MAX_LIST_REPAIRS = 3;
const SCROLL_SETTLE_DELAY = 150;
const ANCHOR_TOLERANCE = 2;
// A shorter scroll can be an accidental touch.
const MIN_READING_DISTANCE = 40;
// Longer than the scrollEventThrottle, so that the retry sends a scroll event.
const ANCHOR_RETRY_DELAY = 80;
// About as long as RESTORE_TIME_LIMIT. The UI thread of a slow Android device
// can be that far behind while it mounts many blocks.
const ANCHOR_MAX_RETRIES = 61;

export const estimateBlockHeight = (
  block,
  { fontSize = 16, lineHeight = 1.6, maxWidth = 340, embeddedImages } = {},
) => {
  if (!block) {
    return 0;
  }
  if (block.type === 'image') {
    const meta = findEmbeddedImageById(embeddedImages, block.imageId);
    const ratio = resolveEmbeddedImageAspectRatio(meta) || 0.85;
    return Math.max(120, computeConstrainedImageHeight(maxWidth, ratio) + 12);
  }
  const plainText = (block.value || '').replace(/<[^>]+>/g, '');
  if (!plainText) {
    return Math.round(fontSize * lineHeight);
  }
  const charsPerLine = Math.max(8, Math.floor(maxWidth / (fontSize * 1.02)));
  const lines = plainText.split('\n').reduce((total, segment) => {
    if (!segment.length) {
      return total + 1;
    }
    return total + Math.max(1, Math.ceil(segment.length / charsPerLine));
  }, 0);
  return Math.max(
    Math.round(fontSize * lineHeight),
    Math.round(lines * fontSize * lineHeight),
  );
};

class NovelHtmlChunk extends PureComponent {
  render() {
    const {
      value,
      renderNode,
      textComponentProps,
      TextComponent,
      // eslint-disable-next-line no-unused-vars
      maxWidth,
    } = this.props;
    return (
      <HtmlView
        value={value}
        renderNode={renderNode}
        textComponentProps={textComponentProps}
        TextComponent={TextComponent}
      />
    );
  }
}

// Tells when all scroll commands sent so far have run and their scroll events
// have arrived. It scrolls a view of its own, which goes through the same queues,
// and waits for the scroll event. It does so twice, as one event can be early:
// - A scroll event that waits for JS is replaced by the next one of its view, in
//   its old place, ahead of the events that other views sent in between.
// - Android runs all commands before it mounts views. One that needs a new view
//   or its layout runs after that, and so after newer commands.
// Once the last event of this view has arrived none is left to be replaced, and
// the next command waits for that mount as well.
class ScrollCommandFence extends PureComponent {
  scrollRef = React.createRef();

  offset = 0;

  waiting = [];

  confirming = [];

  afterCommands(callback) {
    this.waiting.push(callback);
    this.scroll();
  }

  scroll() {
    this.offset = (this.offset + FENCE_STEP) % FENCE_HEIGHT;
    this.scrollRef.current?.scrollTo({ y: this.offset, animated: false });
  }

  handleScroll = ({ nativeEvent: { contentOffset } }) => {
    // Android rounds to pixels.
    if (Math.abs(contentOffset.y - this.offset) > ANCHOR_TOLERANCE) {
      return;
    }
    const confirmed = this.confirming;
    this.confirming = this.waiting;
    this.waiting = [];
    if (this.confirming.length) {
      this.scroll();
    }
    confirmed.forEach((callback) => callback());
  };

  render() {
    return (
      <ScrollView
        ref={this.scrollRef}
        style={styles.fence}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        // A tap on the status bar is for the text.
        scrollsToTop={false}
        onScroll={this.handleScroll}
      >
        <View style={styles.fenceContent} />
      </ScrollView>
    );
  }
}

const NovelPageContext = React.createContext(null);

// The row of a block, which also tells its NovelPage where the block is.
class NovelBlockCell extends PureComponent {
  static contextType = NovelPageContext;

  constructor(props, context) {
    super(props, context);
    // Keep the originating native list context even if the parent list resets.
    this.listContext = context;
  }

  componentWillUnmount() {
    this.listContext.handleBlockUnmount(this.props.index);
  }

  handleLayout = (e) => {
    const { index, onLayout } = this.props;
    onLayout(e);
    this.listContext.handleBlockLayout(index, e.nativeEvent.layout);
  };

  render() {
    const { style, onFocusCapture, children } = this.props;
    return (
      <View
        style={style}
        onFocusCapture={onFocusCapture}
        onLayout={this.handleLayout}
      >
        {children}
      </View>
    );
  }
}

class PercentPill extends PureComponent {
  static contextType = SafeAreaInsetsContext;

  constructor(props) {
    super(props);
    this.state = {
      visible: false,
      pct: '0.0',
    };
  }

  update = (visible, pct) => {
    if (this.state.visible === visible && this.state.pct === pct) {
      return;
    }
    this.setState({ visible, pct });
  };

  render() {
    const { menuOpen, sliderSide, onToggleHeader, i18n } = this.props;
    const isActive = Boolean(onToggleHeader);
    const { visible, pct } = this.state;
    if (!visible || this.props.hidden) {
      return null;
    }
    const side = menuOpen && sliderSide === 'left' ? 'left' : 'right';
    const insets = this.context || {};
    const pos = {
      [side]: 14 + (insets[side] || 0),
      ...(menuOpen ? { top: 72 + (insets.top || 0) } : { bottom: 24 + (insets.bottom || 0) }),
    };
    return (
      <View
        testID="novel-progress-label"
        pointerEvents="none"
        accessible={isActive}
        accessibilityElementsHidden={!isActive}
        importantForAccessibility={isActive ? 'yes' : 'no-hide-descendants'}
        accessibilityRole={isActive ? 'button' : undefined}
        accessibilityLabel={[i18n?.novelReadingProgress, pct + '%'].filter(Boolean).join(': ')}
        accessibilityActions={isActive ? [{
          name: 'activate',
          label: menuOpen ? i18n?.novelHideReadingMenu : i18n?.novelShowReadingMenu,
        }] : undefined}
        onAccessibilityAction={isActive ? ({ nativeEvent }) => {
          if (nativeEvent.actionName === 'activate') onToggleHeader();
        } : undefined}
        style={[styles.percentPill, pos]}
      >
        <Text style={styles.percentPillText}>{pct}%</Text>
      </View>
    );
  }
}

class ScrollIndicator extends PureComponent {
  constructor(props) {
    super(props);
    this.hideTimer = null;
    this.fadeAnimation = null;
    this.isDragging = false;
    this.isUnmounted = false;
    this.opacity = new Animated.Value(0);
    this.state = {
      visible: false,
      thumbTop: 0,
      thumbHeight: SCROLL_INDICATOR_MIN_THUMB_HEIGHT,
    };
  }

  componentWillUnmount() {
    this.isUnmounted = true;
    this.clearHideTimer();
    this.stopFade();
  }

  clearHideTimer() {
    if (this.hideTimer) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }

  stopFade() {
    if (this.fadeAnimation) {
      const animation = this.fadeAnimation;
      this.fadeAnimation = null;
      animation.stop();
    }
  }

  // Each scroll event re-arms a single timer (debounce); while a finger is on
  // the list the indicator is held and no timer is armed.
  scheduleHide() {
    this.clearHideTimer();
    if (this.isDragging || this.isUnmounted) {
      return;
    }
    this.hideTimer = setTimeout(this.fadeOut, SCROLL_INDICATOR_HIDE_DELAY);
  }

  fadeOut = () => {
    this.hideTimer = null;
    this.stopFade();
    const animation = Animated.timing(this.opacity, {
      toValue: 0,
      duration: SCROLL_INDICATOR_FADE_DURATION,
      useNativeDriver: true,
    });
    this.fadeAnimation = animation;
    animation.start(({ finished }) => {
      if (this.fadeAnimation === animation) {
        this.fadeAnimation = null;
      }
      // An interrupted fade (new scroll / drag) reports finished=false and
      // must not hide the indicator that was just re-shown.
      if (finished && !this.isUnmounted && !this.isDragging) {
        this.setState({ visible: false });
      }
    });
  };

  reveal() {
    this.stopFade();
    this.opacity.setValue(1);
    this.scheduleHide();
  }

  hideNow() {
    this.clearHideTimer();
    this.stopFade();
    this.opacity.setValue(0);
    if (this.state.visible) {
      this.setState({ visible: false });
    }
  }

  setDragging = (dragging) => {
    this.isDragging = dragging;
    if (!this.state.visible) {
      return;
    }
    if (dragging) {
      this.clearHideTimer();
      this.stopFade();
      this.opacity.setValue(1);
    } else {
      this.scheduleHide();
    }
  };

  update = (
    scrollable,
    ratio,
    containerHeight,
    effectiveContentHeight,
    showNow = false,
  ) => {
    const thumb = computeScrollIndicatorThumb({
      scrollable,
      ratio,
      containerHeight,
      effectiveContentHeight,
    });
    if (!thumb) {
      this.hideNow();
      return;
    }
    const { thumbTop, thumbHeight } = thumb;

    if (showNow) {
      this.reveal();
    }

    const nextVisible = showNow ? true : this.state.visible;
    if (
      this.state.visible === nextVisible &&
      Math.abs(this.state.thumbTop - thumbTop) < 0.5 &&
      Math.abs(this.state.thumbHeight - thumbHeight) < 0.5
    ) {
      return;
    }
    this.setState({
      visible: nextVisible,
      thumbTop,
      thumbHeight,
    });
  };

  render() {
    const { side } = this.props;
    const { visible, thumbTop, thumbHeight } = this.state;
    if (!visible) {
      return null;
    }
    const pos = side === 'left' ? { left: 3 } : { right: 3 };
    return (
      <Animated.View
        pointerEvents="none"
        testID="novel-scroll-indicator"
        style={[styles.scrollIndicatorTrack, pos, { opacity: this.opacity }]}
      >
        <View
          testID="novel-scroll-indicator-thumb"
          style={[
            styles.scrollIndicatorThumb,
            { top: thumbTop, height: thumbHeight },
          ]}
        />
      </Animated.View>
    );
  }
}

class NovelPage extends PureComponent {
  static contextType = SafeAreaInsetsContext;

  constructor(props) {
    super(props);
    this.listRef = React.createRef();
    this.pillRef = React.createRef();
    this.scrollIndicatorRef = React.createRef();
    this.touchStartX = 0;
    this.touchStartY = 0;
    this.touchStartTime = 0;
    this.modalDragStartY = 0;
    this.modalDragStartThumbTop = 0;
    this.isModalDragging = false;
    this.prefetchedImageIds = new Set();
    this.estimatedHeights = this.computeEstimatedHeights(props);
    this.isAnchorUpdateQueued = false;
    this.anchorTimer = null;
    this.restoreTimer = null;
    this.listCheckTimer = null;
    this.settleTimer = null;
    this.modalTarget = null;
    this.isIndexScrollShifted = false;
    this.listRepairs = 0;
    this.startList(props.openPosition);
    this.state = {
      canSeek: false,
      modalDragging: false,
      modalThumbTop: 0,
      listKey: 0,
      ...this.getStartState(),
    };
  }

  componentDidMount() {
    this.prefetchAheadIllustMetadata(-1);
    this.appStateSubscription = AppState.addEventListener(
      'change',
      this.handleAppStateChange,
    );
    this.startRestoreTimer();
  }

  componentDidUpdate(prevProps) {
    const seekContextChanged =
      (!this.props.menuOpen && prevProps.menuOpen) ||
      this.props.blocks !== prevProps.blocks ||
      this.props.rightToLeft !== prevProps.rightToLeft ||
      this.props.pageCount !== prevProps.pageCount ||
      this.props.sliderSide !== prevProps.sliderSide ||
      this.props.openPosition !== prevProps.openPosition ||
      this.props.fontSize !== prevProps.fontSize ||
      this.props.lineHeight !== prevProps.lineHeight ||
      this.props.maxWidth !== prevProps.maxWidth ||
      this.props.windowHeight !== prevProps.windowHeight;
    if (this.props.blocks !== prevProps.blocks || this.props.openPosition !== prevProps.openPosition) {
      this.seekEpoch = {};
    }
    if (seekContextChanged) {
      this.clearSeekHistory();
      if (this.isModalDragging) this.handleModalRelease();
    }
    if (this.props.menuOpen !== prevProps.menuOpen ||
        this.props.rightToLeft !== prevProps.rightToLeft ||
        this.props.pageCount !== prevProps.pageCount) {
      this.syncPercentPill();
    }
    if (this.props.onMeasuredProgress && !prevProps.onMeasuredProgress) {
      // A neighboring scene can already be laid out at its last reading
      // place. Its metadata must be reacquired when it becomes the active
      // scene, even if the reader does not scroll again.
      this.activeMeasurementPending = true;
      this.queueMeasuredPage();
    } else if (!this.props.onMeasuredProgress) {
      this.activeMeasurementPending = false;
    }
    const isTextResized =
      this.props.fontSize !== prevProps.fontSize ||
      this.props.lineHeight !== prevProps.lineHeight ||
      this.props.maxWidth !== prevProps.maxWidth;
    if (
      isTextResized ||
      this.props.blocks !== prevProps.blocks ||
      this.props.embeddedImages !== prevProps.embeddedImages
    ) {
      this.estimatedHeights = this.computeEstimatedHeights(this.props);
      if (this.props.blocks !== prevProps.blocks) {
        this.prefetchedImageIds.clear();
        this.highestRenderedIndex = Math.min(
          Math.max(0, (this.props.blocks ? this.props.blocks.length : 0) - 1),
          INITIAL_NUM_TO_RENDER - 1,
        );
        this.prefetchAheadIllustMetadata(-1);
        this.blockLayouts.length = Math.min(
          this.blockLayouts.length,
          this.getBlockCount(),
        );
        this.measuredCount = 0;
        this.releasedAnchor = null;
        if (this.anchor && this.anchor.block >= this.getBlockCount()) {
          this.anchor = limitPosition(this.anchor, this.getBlockCount());
        }
      }
      if (isTextResized) {
        this.restartList();
      } else {
        this.syncPercentPill();
      }
    }
    const { openPosition } = this.props;
    if (openPosition && openPosition !== prevProps.openPosition) {
      this.anchor = limitPosition(openPosition, this.getBlockCount());
      this.reportedPosition = this.anchor;
      this.restoreTriesLeft = ANCHOR_MAX_RETRIES;
      this.partRead = null;
      this.queueAnchorUpdate();
    }
  }

  componentWillUnmount() {
    this.pageUnmounted = true;
    this.seekOrigin = null;
    this.seekUndo = null;
    this.listLifetime = null;
    this.reportPosition();
    this.appStateSubscription.remove();
    this.clearTimers();
  }

  clearTimers() {
    clearTimeout(this.anchorTimer);
    clearTimeout(this.restoreTimer);
    clearTimeout(this.listCheckTimer);
    clearTimeout(this.settleTimer);
    this.anchorTimer = null;
    this.listCheckTimer = null;
  }

  getBlockCount() {
    const { blocks } = this.props;
    return blocks ? blocks.length : 0;
  }

  prefetchAheadIllustMetadata(fromIndex) {
    const { blocks = [], embeddedImages } = this.props;
    let prefetchedCount = 0;
    for (
      let i = Math.max(0, fromIndex + 1);
      i < blocks.length && prefetchedCount < 3;
      i += 1
    ) {
      const block = blocks[i];
      if (
        block &&
        block.type === 'image' &&
        block.imageId &&
        block.imageKind !== 'uploadedimage'
      ) {
        const cacheKey = String(block.imageId);
        if (
          !this.prefetchedImageIds.has(cacheKey) &&
          !findEmbeddedImageById(embeddedImages, block.imageId)
        ) {
          this.prefetchedImageIds.add(cacheKey);
          prefetchIllustDetail(block.imageId);
        }
        prefetchedCount += 1;
      }
    }
  }

  computeEstimatedHeights(props) {
    const {
      blocks = [],
      fontSize,
      lineHeight,
      maxWidth,
      embeddedImages,
    } = props;
    return blocks.map((block) =>
      estimateBlockHeight(block, {
        fontSize,
        lineHeight,
        maxWidth,
        embeddedImages,
      }),
    );
  }

  getUnrenderedTailHeight() {
    let tail = 0;
    for (
      let i = this.highestRenderedIndex + 1;
      i < this.estimatedHeights.length;
      i += 1
    ) {
      tail += this.estimatedHeights[i];
    }
    return tail;
  }

  getEffectiveContentHeight() {
    return this.contentHeight + this.getUnrenderedTailHeight();
  }

  getScrollable() {
    return Math.max(0, this.getEffectiveContentHeight() - this.containerHeight);
  }

  // A short page has no scroll event to signal completion. Require actual
  // text-row layouts and a matching content size, not the initial 0/0 or an
  // image placeholder that may acquire dimensions later.
  isMeasuredShortText() {
    const { blocks } = this.props;
    return this.containerHeight > 0 && this.contentHeight > 0 &&
      this.contentHeight <= this.containerHeight && blocks?.length > 0 &&
      !this.hasUnverifiedImageGeometry() &&
      blocks.every((_block, i) => {
        const layout = this.blockLayouts[i];
        return layout?.isMounted && layout.height > 0 &&
          layout.y + layout.height <= this.contentHeight + 1;
      });
  }

  getRatio() {
    const scrollable = this.getScrollable();
    if (!scrollable) return this.isMeasuredShortText() ? 1 : 0;
    return Math.max(0, Math.min(1, this.scrollY / scrollable));
  }

  // --- Reading place ---
  // For a list that is about to be mounted, and is to open at `position`.
  startList(position) {
    // Detached native lists, old index retries, and their late scroll/ACK events
    // must never act on the replacement list.
    this.listLifetime = {};
    this.isAnchorUpdateQueued = false;
    this.measurementQueued = false;
    this.seekEpoch = {};
    this.listEventProps = null;
    const lifetime = this.listLifetime;
    this.cellContext = {
      handleBlockUnmount: (index) => {
        if (lifetime === this.listLifetime) this.handleBlockUnmount(index);
      },
      handleBlockLayout: (index, layout) => {
        if (lifetime === this.listLifetime) this.handleBlockLayout(index, layout);
      },
    };
    this.scrollY = 0;
    this.pendingMeasurement = null;
    this.contentHeight = 0;
    this.containerHeight = 0;
    this.highestRenderedIndex = Math.min(
      Math.max(0, this.getBlockCount() - 1),
      INITIAL_NUM_TO_RENDER - 1,
    );
    // Layouts of the blocks in the coordinates of the scroll offset.
    this.blockLayouts = [];
    // How many blocks from the start on have been measured.
    this.measuredCount = 0;
    // The place that is kept at the top edge, whatever changes its size. Null
    // while the reader moves the text.
    this.anchor = limitPosition(position, this.getBlockCount());
    // The anchor that the reader took over from, and the offset at that time.
    this.releasedAnchor = null;
    this.releasedScrollY = 0;
    this.reportedPosition = this.anchor;
    // Only a scroll event tells that the list got there, not that it was told to.
    this.isAnchorReached = isTopOfPage(this.anchor);
    // From RESTORE_TIME_LIMIT on, not all blocks have to be measured.
    this.isRestoreTimeUp = false;
    this.restoreTriesLeft = ANCHOR_MAX_RETRIES;
    this.restoreTarget = null;
    // Whether the try after all others have run is still to come.
    this.hasLastTry = true;
    // Set while commands to go to the anchor can still arrive. `isAsked` once the
    // answer that all have run is on its way, `isAtPlace` from when the text got
    // there until the reader chooses another place.
    this.openCommands = null;
    // Whether the reader took over while they could.
    this.areCommandsLate = false;
    // Whether Android can still keep one of them for a later layout.
    this.isCommandKept = false;
    // Whether the next scroll event can still tell of one of them.
    this.isScrollUnclear = false;
    // How far the reader has scrolled since taking over from a list that had not
    // reached this place, as a part of getReadingDistance(). Null once it did, or
    // the reader chose another one.
    this.partRead = this.isAnchorReached ? null : 0;
    // Whether the text has been at the saved place, or the reader chose it.
    this.isPlaceSeen = this.isAnchorReached;
    this.isDragging = false;
    this.hasMomentum = false;
    // The offset that the list was told to scroll to, until a scroll event
    // confirms it.
    this.requestedScrollY = null;
    // FlatList virtualizes around the last onScroll event it received. End
    // events can be newer than that window, so preserve both observations.
    this.listScrollY = 0;
    this.nativeScrollY = 0;
  }

  getStartState() {
    return {
      isRestoring: !this.isAnchorReached,
      numToRender: this.isAnchorReached
        ? INITIAL_NUM_TO_RENDER
        : Math.min(this.getNumToRestore(), RESTORE_BATCH_SIZE),
    };
  }

  // The list keeps the heights of the blocks that it no longer renders, and
  // finds the blocks on the screen with them. Once all text has another size
  // that leads to other blocks, and the screen can stay empty. So the page is
  // opened again at its place, with a new list.
  restartList() {
    this.reportPosition();
    this.clearTimers();
    this.setScrollIndicatorDragging(false);
    const pending = this.pendingMeasurement === this.reportedPosition;
    this.startList(this.reportedPosition);
    if (pending) this.pendingMeasurement = this.anchor;
    this.setState(
      ({ listKey }) => ({ listKey: listKey + 1, ...this.getStartState() }),
      () => this.startRestoreTimer(),
    );
  }

  startRestoreTimer() {
    clearTimeout(this.restoreTimer);
    if (this.state.isRestoring) {
      this.restoreTimer = setTimeout(
        this.handleRestoreTimeout,
        RESTORE_TIME_LIMIT,
      );
    }
  }

  // Also blocks below the place, so that it can get to the top edge.
  getNumToRestore() {
    return Math.min(
      this.anchor.block + INITIAL_NUM_TO_RENDER,
      this.getBlockCount(),
    );
  }

  handleAppStateChange = (nextAppState) => {
    if (nextAppState !== 'active') {
      this.clearSeekHistory();
      if (this.isModalDragging) this.handleModalRelease();
      this.reportPosition();
    }
  };

  handleBlockLayout = (index, { y, height }) => {
    const previous = this.blockLayouts[index];
    this.blockLayouts[index] = { y, height, isMounted: true };
    if (!previous || previous.y !== y || previous.height !== height) {
      this.queueGeometryMeasurement();
    } else {
      this.queueMeasuredPage();
    }
    this.queueAnchorUpdate();
  };

  handleBlockUnmount = (index) => {
    const layout = this.blockLayouts[index];
    if (layout) {
      this.blockLayouts[index] = { ...layout, isMounted: false };
      this.queueAnchorUpdate();
    }
  };

  // One change of the page arrives as many layout events, all in one task.
  queueAnchorUpdate() {
    if (!this.anchor || this.isAnchorUpdateQueued) {
      return;
    }
    const lifetime = this.listLifetime;
    this.isAnchorUpdateQueued = true;
    Promise.resolve().then(() => {
      if (this.listLifetime !== lifetime) return;
      this.isAnchorUpdateQueued = false;
      this.keepAnchor();
    });
  }

  renderMoreToRestore(count) {
    this.setState(({ numToRender }) => ({
      numToRender: Math.min(
        Math.max(numToRender, count),
        numToRender + RESTORE_BATCH_SIZE,
      ),
    }));
  }

  // The offset with the anchor at the top edge, or as close as the end of the
  // page allows. Null while that is unknown.
  getAnchorScrollY() {
    const { block, offset } = this.anchor;
    if (isTopOfPage(this.anchor)) {
      return 0;
    }
    const layout = this.blockLayouts[block];
    if (
      !layout ||
      !(layout.height > 0) ||
      !(this.containerHeight > 0) ||
      !(this.contentHeight > 0)
    ) {
      return null;
    }
    const maxScrollY = Math.max(0, this.contentHeight - this.containerHeight);
    const scrollY = layout.y + offset * layout.height;
    if (scrollY <= maxScrollY) {
      return scrollY;
    }
    const isEndRendered = this.blockLayouts.length === this.getBlockCount();
    return isEndRendered || this.isAnchorReached ? maxScrollY : null;
  }

  // Whether everything that decides where the anchor is has been measured.
  isAnchorMeasured() {
    if (
      this.isAnchorReached ||
      (this.isRestoreTimeUp && this.getAnchorScrollY() !== null)
    ) {
      return true;
    }
    if (!(this.containerHeight > 0) || !(this.contentHeight > 0)) {
      return false;
    }
    while (this.blockLayouts[this.measuredCount]?.height > 0) {
      this.measuredCount += 1;
    }
    const numToRestore = this.getNumToRestore();
    if (
      this.measuredCount >= numToRestore &&
      this.getAnchorScrollY() !== null
    ) {
      return true;
    }
    if (this.measuredCount >= this.state.numToRender) {
      this.renderMoreToRestore(
        Math.max(numToRestore, this.measuredCount + INITIAL_NUM_TO_RENDER),
      );
    }
    return false;
  }

  isAtAnchor() {
    const scrollY = this.getAnchorScrollY();
    return (
      scrollY !== null &&
      this.requestedScrollY === null &&
      Math.abs(scrollY - this.scrollY) <= ANCHOR_TOLERANCE
    );
  }

  // Puts the anchor back to the top edge after anything changed.
  keepAnchor = (retries = ANCHOR_MAX_RETRIES) => {
    clearTimeout(this.anchorTimer);
    this.anchorTimer = null;
    const list = this.listRef.current;
    if (!list || !this.anchor || !this.isAnchorMeasured()) {
      return;
    }
    const scrollY = this.getAnchorScrollY();
    if (scrollY === null) {
      return;
    }
    if (this.isAtAnchor()) {
      this.scrollY = scrollY;
      this.handleAnchorReached();
      return;
    }
    const restoring = !this.isAnchorReached && this.partRead !== null;
    const target = [scrollY, this.contentHeight, this.containerHeight].join();
    if (restoring && target !== this.restoreTarget) {
      // Another layout is worth trying again, the same one reported twice is not.
      this.restoreTarget = target;
      this.restoreTriesLeft = ANCHOR_MAX_RETRIES;
      this.hasLastTry = true;
    }
    if (!retries || (restoring && !this.restoreTriesLeft)) {
      // The list has not confirmed this place; revealing the text is enough.
      this.showText();
      if (restoring && this.openCommands && !this.openCommands.isAsked) {
        this.confirmCommands();
      }
      return;
    }
    // Android can run this before it has the layout that asked for it, and then
    // limits it to the old height of the content. It also leaves out a scroll
    // event that follows another one closely, and there is none for the same
    // offset again, so every other try is a pixel off.
    this.requestedScrollY = retries % 2 ? scrollY : Math.abs(scrollY - 1);
    if (restoring) {
      this.restoreTriesLeft -= 1;
    }
    this.openCommands = { isAsked: false };
    list.scrollToOffset({ offset: this.requestedScrollY, animated: false });
    this.anchorTimer = setTimeout(
      this.keepAnchor,
      ANCHOR_RETRY_DELAY,
      retries - 1,
    );
  };

  handleAnchorReached() {
    // Already true for a place that the reader scrolled to.
    if (!this.isAnchorReached) {
      this.partRead = null;
      this.isPlaceSeen = true;
    }
    this.isAnchorReached = true;
    this.queueMeasuredPage();
    if (this.openCommands && !this.openCommands.isAsked) {
      // One of the earlier tries can still arrive.
      this.confirmCommands();
    }
    this.showText();
    if (!this.listCheckTimer) {
      this.listCheckTimer = setTimeout(this.checkList, LIST_CHECK_DELAY);
    }
  }

  confirmCommands() {
    const { openCommands } = this;
    openCommands.isAsked = true;
    this.props.afterScrollCommands(() => {
      if (this.openCommands !== openCommands) {
        // There are newer ones.
        return;
      }
      this.openCommands = null;
      this.queueMeasuredPage();
      if (!this.isAnchorReached && this.partRead !== null && this.hasLastTry) {
        // The content is there now, so another one gets to the place, and
        // replaces one that Android may have kept.
        this.hasLastTry = false;
        this.restoreTriesLeft = 1;
        this.queueAnchorUpdate();
      }
      if (
        Platform.OS === 'android' &&
        this.areCommandsLate &&
        // Commands run in order. So once the text is at the place, the others
        // only lead there again, and that is still the saved place.
        !openCommands.isAtPlace &&
        (this.isDragging || this.hasMomentum)
      ) {
        // Android does not tell whether one of them moved the text during this
        // gesture. It can also leave out that event, and then the next one has
        // the new offset. The rest of the gesture counts.
        this.partRead = 0;
        this.isScrollUnclear = true;
      }
      this.areCommandsLate = false;
    });
  }

  // Android keeps a command that came before the content until the list is laid
  // out again, which can be much later. That is now. Until then the text is left
  // alone, as another command could be late as well.
  handleKeptCommand() {
    this.isCommandKept = false;
    if (this.anchor) {
      // Goes to the place again, although the list is there.
      this.requestedScrollY = this.scrollY;
    } else {
      this.areCommandsLate = true;
      this.openCommands = { isAsked: false };
      this.confirmCommands();
    }
  }

  isScreenRendered() {
    const bottom = this.scrollY + this.containerHeight;
    let y = this.scrollY;
    for (let i = this.anchor.block; y < bottom; i += 1) {
      const layout = this.blockLayouts[i];
      if (!layout) {
        break;
      }
      if (!layout.isMounted) {
        return false;
      }
      y = layout.y + layout.height;
    }
    return true;
  }

  checkList = () => {
    this.listCheckTimer = null;
    // The list renders what is around the offset it knows.
    if (Math.abs(this.listScrollY - this.scrollY) >= this.containerHeight) {
      return;
    }
    if (this.listRepairs >= MAX_LIST_REPAIRS) {
      // The list keeps all blocks down to the place, so the screen is not empty.
      return;
    }
    if (this.anchor && this.isAnchorReached && !this.isScreenRendered()) {
      // Many pictures that got their size at once can mislead it as well.
      this.listRepairs += 1;
      this.restartList();
    } else if (this.anchor && hasOpenIllustDetailRequests()) {
      // Pictures above the place that come back later with their real height
      // would push the text away.
      this.listCheckTimer = setTimeout(this.checkList, LIST_CHECK_DELAY);
    } else {
      // The blocks above the place are no longer needed.
      this.setState({ numToRender: INITIAL_NUM_TO_RENDER });
    }
  };

  handleRestoreTimeout = () => {
    this.showText();
    // Remember the deadline even if the target row has not reported layout
    // yet. Its later measurement can trigger a bounded attempt, not an ACK.
    this.isRestoreTimeUp = true;
    this.queueAnchorUpdate();
  };

  showText() {
    clearTimeout(this.restoreTimer);
    if (this.state.isRestoring) {
      this.setState({ isRestoring: false }, () => this.syncPercentPill());
    }
  }

  releaseAnchor(scrollY = this.scrollY) {
    this.requestedScrollY = null;
    this.listRepairs = 0;
    if (!this.anchor) {
      return;
    }
    if (!this.isAnchorReached && this.partRead !== null) {
      this.partRead = 0;
    }
    if (this.openCommands) {
      this.areCommandsLate = true;
      this.isCommandKept = Platform.OS === 'android';
      if (!this.isMoving()) {
        // It was one of them, not the reader.
        this.partRead = 0;
      }
      // Also asks again if an answer got lost.
      this.confirmCommands();
    }
    this.releasedAnchor = this.isAnchorReached ? this.anchor : null;
    this.releasedScrollY = scrollY;
    this.anchor = null;
    this.isAnchorReached = true;
    this.isRestoreTimeUp = false;
    clearTimeout(this.anchorTimer);
    this.anchorTimer = null;
    this.showText();
  }

  // Whether the reader did not cause a scroll event: it is from the way to the
  // anchor, or the content became too short for the old offset.
  isOwnScroll({ contentOffset, contentSize, layoutMeasurement }, prevScrollY) {
    if (this.anchorTimer || !this.isAnchorReached || this.isAtAnchor()) {
      return true;
    }
    return Boolean(
      contentSize &&
        layoutMeasurement &&
        contentOffset.y < prevScrollY &&
        contentOffset.y >= contentSize.height - layoutMeasurement.height - 1,
    );
  }

  getCurrentPosition() {
    if (this.anchor) {
      return this.anchor;
    }
    if (this.modalTarget && this.modalTarget.block !== undefined) {
      const { block, offset } = this.modalTarget;
      return { block, offset };
    }
    let scrollY = this.modalTarget ? this.modalTarget.scrollY : this.scrollY;
    if (this.contentHeight > 0 && this.containerHeight > 0) {
      const maxScrollY = Math.max(0, this.contentHeight - this.containerHeight);
      scrollY = Math.max(0, Math.min(scrollY, maxScrollY));
    }
    // The page can be too short for the anchor to be at the top edge, for now if
    // its pictures have no size yet. A touch that scrolls nothing keeps it.
    if (
      this.releasedAnchor &&
      !this.modalTarget &&
      Math.abs(scrollY - this.releasedScrollY) <= ANCHOR_TOLERANCE
    ) {
      return this.releasedAnchor;
    }
    return findPositionAt(this.blockLayouts, scrollY);
  }

  // A place that the list never reached stays saved until the reader has clearly
  // read on from somewhere else: by a whole screen, or by half of a page that is
  // too short for that.
  getReadingDistance() {
    return Math.max(
      MIN_READING_DISTANCE,
      Math.min(this.containerHeight, this.getScrollable() / 2),
    );
  }

  isSavedPlaceKept() {
    return this.partRead !== null && Math.abs(this.partRead) < 1;
  }

  trackReading(distance) {
    if (this.partRead === null) {
      return;
    }
    if (Math.abs(distance) >= this.containerHeight) {
      // Too far for one scroll event of the reader: it is a late command, and
      // where that leads to counts as little as the place where the list was. If
      // it was a fast fling after all, its slow end is long enough to count.
      this.partRead = 0;
    } else if (this.isSavedPlaceKept()) {
      this.partRead += distance / this.getReadingDistance();
    }
  }

  // Neither row layout nor the existence of image metadata proves that an
  // inline image has reached its final decoded height: the viewer can still
  // switch its placeholder/preview/failure or use a different source URL.
  // Such pages supply a useful estimated percent, but not a completion bit.
  hasUnverifiedImageGeometry() {
    return Boolean(this.props.blocks?.some((block) => block.type === 'image' ||
      (typeof block.value === 'string' && /<px-image(?=[\s/>])/i.test(block.value))));
  }

  getMeasuredProgress() {
    if (this.state.isRestoring || !this.isAnchorReached || this.isSavedPlaceKept() ||
        this.isMoving() || this.openCommands || this.requestedScrollY !== null ||
        this.modalTarget || (this.anchor && !this.isAtAnchor()) || this.containerHeight <= 0 || this.contentHeight <= 0) return null;
    if (this.isMeasuredShortText()) return { ratio: 1, end: true, measured: true };
    const last = this.blockLayouts[this.getBlockCount() - 1];
    const max = this.contentHeight - this.containerHeight;
    const measured = !this.hasUnverifiedImageGeometry() &&
      Boolean(last?.isMounted && last.height > 0 &&
        last.y + last.height <= this.contentHeight + 1 &&
        this.getUnrenderedTailHeight() === 0);
    const end = measured && max > 0 && last?.isMounted &&
      last.y + last.height <= this.contentHeight + 1 &&
      Math.abs(this.scrollY - max) <= 1;
    return max > 0 ? { ratio: this.getRatio(), end: Boolean(end), measured } : null;
  }

  reportMeasuredPage = () => {
    this.measurementQueued = false;
    const { onMeasuredProgress, sceneIndex } = this.props;
    if (!this.pageUnmounted && this.props.onResumeReady && this.props.openPosition &&
        this.contentHeight > 0 && this.containerHeight > 0 && this.isAnchorReached &&
        this.isPlaceSeen && !this.state.isRestoring && this.anchor && this.isAtAnchor() &&
        this.blockLayouts[this.props.openPosition.block]?.height > 0 &&
        this.anchor?.block === this.props.openPosition.block &&
        this.anchor?.offset === this.props.openPosition.offset) {
      this.props.onResumeReady(sceneIndex);
    }
    if (this.pageUnmounted || !onMeasuredProgress || !this.isPlaceSeen) return;
    const { anchor, reportedPosition } = this;
    const confirmedPosition = anchor && reportedPosition &&
      anchor.block === reportedPosition.block &&
      anchor.offset === reportedPosition.offset;
    const isShort = this.isMeasuredShortText() && isTopOfPage(reportedPosition);
    // This callback never modifies the content anchor. Only publish when that
    // same committed place is confirmed, including after layout changes.
    const needsMeasurement = (confirmedPosition && this.activeMeasurementPending) ||
      (anchor && this.pendingMeasurement === anchor) || isShort;
    if (!needsMeasurement || !anchor) return;
    const sample = this.getMeasuredProgress();
    if (sample) {
      this.pendingMeasurement = null;
      this.activeMeasurementPending = false;
      this.hasEmittedMeasurement = true;
      if (isShort) {
        // Block layout can arrive after the last content-size event.
        this.syncPercentPill();
      }
      onMeasuredProgress(sceneIndex, sample);
    }
  };

  queueGeometryMeasurement() {
    if (this.props.onMeasuredProgress && this.hasEmittedMeasurement) {
      this.activeMeasurementPending = true;
    }
    this.queueMeasuredPage();
  }

  queueMeasuredPage() {
    if (this.measurementQueued || (!this.props.onMeasuredProgress && !this.props.onResumeReady)) return;
    this.measurementQueued = true;
    const lifetime = this.listLifetime;
    Promise.resolve().then(() => {
      if (this.listLifetime === lifetime) this.reportMeasuredPage();
    });
  }

  reportPosition() {
    if (
      this.isSavedPlaceKept() ||
      // Only the end of the drag tells whether a command moved the text.
      (this.areCommandsLate && this.isDragging)
    ) {
      return;
    }
    const { onPositionChange, sceneIndex } = this.props;
    const position = this.getCurrentPosition();
    if (position && position !== this.reportedPosition) {
      this.reportedPosition = position;
      this.isPlaceSeen = true;
      if (this.openCommands) {
        this.openCommands.isAtPlace = false;
      }
      if (onPositionChange) {
        const sample = this.getMeasuredProgress();
        // A seek can commit its semantic target before native scroll/layout
        // acknowledges the new pixels. Never persist the previous percent.
        this.pendingMeasurement = sample ? null : position;
        if (sample && this.props.onMeasuredProgress) {
          this.activeMeasurementPending = false;
          this.hasEmittedMeasurement = true;
        }
        onPositionChange(sceneIndex, position, sample);
      }
    }
  }

  isMoving() {
    return this.isDragging || this.hasMomentum || this.isModalDragging;
  }

  scheduleScrollSettled() {
    clearTimeout(this.settleTimer);
    if (!this.anchor && !this.isMoving()) {
      this.settleTimer = setTimeout(
        this.handleScrollSettled,
        SCROLL_SETTLE_DELAY,
      );
    }
  }

  handleScrollSettled = () => {
    clearTimeout(this.settleTimer);
    this.anchor = this.getCurrentPosition();
    this.reportPosition();
    this.queueAnchorUpdate();
    this.queueMeasuredPage();
  };

  readScrollY(e) {
    const {
      contentOffset,
      contentSize = { height: this.contentHeight },
      layoutMeasurement = { height: this.containerHeight },
    } = (e && e.nativeEvent) || {};
    if (contentOffset) {
      // iOS lets the text be pulled beyond its ends. That is not reading.
      const maxScrollY = contentSize.height - layoutMeasurement.height;
      const limit = (y) => Math.max(0, Math.min(y, maxScrollY));
      const distance = limit(contentOffset.y) - limit(this.scrollY);
      this.scrollY = contentOffset.y;
      // End-drag and end-momentum events can report a position that was
      // skipped by the throttled onScroll stream. Keep this native observation
      // separate from optimistic scrollToOffset writes.
      this.nativeScrollY = contentOffset.y;
      if (Math.abs(distance) > ANCHOR_TOLERANCE && !this.isAnchorReached) {
        // The list obeys after all, so it is worth trying again.
        this.restoreTriesLeft = ANCHOR_MAX_RETRIES;
      }
      if (
        this.requestedScrollY !== null &&
        Math.abs(this.scrollY - this.requestedScrollY) <= ANCHOR_TOLERANCE
      ) {
        this.requestedScrollY = null;
        if (this.openCommands) {
          this.openCommands.isAtPlace = true;
        }
      } else if (this.isScrollUnclear) {
        this.partRead = 0;
      } else if (
        distance !== 0 &&
        this.isAnchorReached &&
        this.areCommandsLate &&
        // A command moves the list at once, without momentum.
        !this.isMoving()
      ) {
        // A superseded native command can land anywhere: it is limited to the
        // height that the content had at that time. It moved the view, not the
        // bookmark; reading on can choose a new place.
        this.partRead = 0;
      } else {
        this.trackReading(distance);
      }
      this.isScrollUnclear = false;
    }
  }

  syncPercentPill(overrideRatio = null, showIndicator = false) {
    if (this.state.isRestoring) {
      return;
    }
    const scrollable = this.getScrollable();
    const visible = scrollable > 10;
    const ratio = overrideRatio !== null ? overrideRatio : this.getRatio();
    const pct = this.getBookPercent(ratio).toFixed(1);
    if (this.props.menuOpen && !this.isModalDragging) {
      const top = this.getModalThumbTop();
      if (top !== this.state.modalThumbTop || visible !== this.state.canSeek) {
        this.setState({ modalThumbTop: top, canSeek: visible });
      }
    }
    if (this.pillRef.current) {
      this.pillRef.current.update(visible || this.props.pageCount > 1 || this.isMeasuredShortText(), pct);
    }
    if (this.scrollIndicatorRef.current) {
      this.scrollIndicatorRef.current.update(
        scrollable,
        ratio,
        this.containerHeight,
        this.getEffectiveContentHeight(),
        showIndicator,
      );
    }
  }

  handleScroll = (e) => {
    const prevScrollY = this.scrollY;
    this.readScrollY(e);
    this.listScrollY = this.scrollY;
    if (this.anchor) {
      if (!this.isOwnScroll(e.nativeEvent, prevScrollY)) {
        this.releaseAnchor(prevScrollY);
      } else if (!this.anchorTimer || this.isAtAnchor()) {
        this.queueAnchorUpdate();
      }
    }
    this.scheduleScrollSettled();
    if (!this.isModalDragging) {
      this.syncPercentPill(null, !this.anchor);
    }
  };

  setScrollIndicatorDragging(dragging) {
    if (this.scrollIndicatorRef.current) {
      this.scrollIndicatorRef.current.setDragging(dragging);
    }
  }

  handleScrollBeginDrag = (e) => {
    const { contentOffset } = (e && e.nativeEvent) || {};
    this.touchStartTime = 0;
    this.seekEpoch = {};
    if (this.props.menuOpen) {
      this.clearSeekHistory();
      this.props.onHideMenu?.();
    }
    if (contentOffset) {
      // Android leaves out a scroll event that follows another one closely. So
      // the list can have moved since, but not by this finger.
      this.scrollY = contentOffset.y;
      this.nativeScrollY = contentOffset.y;
      this.isScrollUnclear = false;
    }
    this.setScrollIndicatorDragging(true);
    this.isDragging = true;
    this.hasMomentum = false;
    this.releaseAnchor();
    clearTimeout(this.settleTimer);
  };

  handleScrollEndDrag = (e) => {
    this.setScrollIndicatorDragging(false);
    this.readScrollY(e);
    this.isDragging = false;
    this.scheduleScrollSettled();
  };

  handleMomentumScrollBegin = () => {
    this.hasMomentum = true;
    clearTimeout(this.settleTimer);
  };

  // iOS also sends this after a scroll without a finger.
  handleMomentumScrollEnd = (e) => {
    if (this.isDragging && this.areCommandsLate) {
      // The finger is still down, so a command moved the text.
      this.readScrollY(e);
      this.partRead = 0;
      return;
    }
    this.setScrollIndicatorDragging(false);
    this.readScrollY(e);
    this.isDragging = false;
    this.hasMomentum = false;
    if (!this.anchor && !this.isModalDragging) {
      this.handleScrollSettled();
    }
  };

  // Only iOS sends this, and only after a tap on the status bar. So the reader
  // did scroll there, even if it looked like a late command until now: this comes
  // half a second or more after the last scroll event.
  handleScrollToTop = (e) => {
    this.handleScroll(e);
    // A command can stop the list on its way, which sends this as well.
    if (
      this.scrollY > ANCHOR_TOLERANCE ||
      !this.isAnchorReached ||
      this.isMoving()
    ) {
      return;
    }
    if (this.isSavedPlaceKept()) {
      this.partRead = this.isPlaceSeen
        ? null
        : (this.scrollY - this.releasedScrollY) / this.getReadingDistance();
    }
    this.handleScrollSettled();
  };

  handleContentSizeChange = (_w, h) => {
    const changed = this.contentHeight !== h;
    this.contentHeight = h;
    if (changed) this.queueGeometryMeasurement();
    this.queueAnchorUpdate();
    if (!this.isModalDragging) {
      this.syncPercentPill();
    }
  };

  handleLayout = (e) => {
    const height = e.nativeEvent.layout.height;
    const changed = this.containerHeight !== height;
    this.containerHeight = height;
    if (changed) this.queueGeometryMeasurement();
    if (this.isCommandKept) {
      this.handleKeptCommand();
    }
    this.queueAnchorUpdate();
    if (!this.isModalDragging) {
      this.syncPercentPill();
    }
  };

  handleTouchStart = (e) => {
    const touch = e && e.nativeEvent;
    if (!touch) return;
    this.touchStartX = touch.pageX;
    this.touchStartY = touch.pageY;
    this.touchStartTime = Date.now();
  };

  handleTouchEnd = (e) => {
    const { onToggleHeader, shouldIgnoreTap } = this.props;
    const touch = e && e.nativeEvent;
    if (!onToggleHeader || !touch || !this.touchStartTime) {
      return;
    }
    const dx = Math.abs(touch.pageX - this.touchStartX);
    const dy = Math.abs(touch.pageY - this.touchStartY);
    const dt = Date.now() - this.touchStartTime;
    this.touchStartTime = 0;
    if (dx < 10 && dy < 10 && dt < 280) {
      if (shouldIgnoreTap && shouldIgnoreTap()) {
        return;
      }
      onToggleHeader();
    }
  };

  handleScrollToIndexFailed = (info) => {
    if (!this.listRef.current) {
      return;
    }
    // The list only renders more after a scroll event at the end of what it
    // has. As in keepAnchor, the same offset again would give none.
    this.isIndexScrollShifted = !this.isIndexScrollShifted;
    const offset = Math.max(
      0,
      Math.min(
        info.averageItemLength * info.index,
        this.contentHeight - this.containerHeight,
      ) - (this.isIndexScrollShifted ? 1 : 0),
    );
    this.listRef.current.scrollToOffset({ offset, animated: false });
    const list = this.listRef.current;
    const seekEpoch = this.seekEpoch;
    const lifetime = this.listLifetime;
    setTimeout(() => {
      // The same block can be a different seek, or belong to a new list.
      if (this.listLifetime !== lifetime || this.listRef.current !== list || this.seekEpoch !== seekEpoch) return;
      // Not after the slider or the reader moved on.
      const target = this.modalTarget || this.anchor;
      if (this.listRef.current && target && target.block === info.index) {
        this.listRef.current.scrollToIndex({
          index: info.index,
          animated: false,
          viewPosition: 0,
        });
      }
    }, 60);
  };

  // --- Modal navigation ---
  getBookPercent(ratio) {
    const count = this.props.pageCount || 1;
    const page = this.props.rightToLeft ? count - 1 - this.props.sceneIndex : this.props.sceneIndex;
    return 100 * Math.max(0, Math.min(1, (page + ratio) / count));
  }

  getModalTrackHeight() {
    const { windowHeight } = this.props;
    const height =
      typeof windowHeight === 'number' && windowHeight > 0
        ? windowHeight
        : Dimensions.get('window').height;
    const insets = this.context || {};
    const viewport = this.containerHeight || height;
    return Math.max(0, viewport - 220 - (insets.top || 0) - (insets.bottom || 0));
  }

  getModalThumbTop() {
    const ratio = this.getRatio();
    const trackH = this.getModalTrackHeight();
    return ratio * Math.max(0, trackH - MODAL_THUMB_H);
  }

  clearSeekHistory() {
    this.seekOrigin = null;
    this.seekUndo = null;
    if (this.state.seekUndo) this.setState({ seekUndo: null });
  }

  captureSeekOrigin() {
    const scrollable = this.getScrollable();
    if (!scrollable) return null;
    // Use one native observation for both the anchor and its caption, not an
    // optimistic scrollToOffset that hasn't reached the screen yet.
    const confirmedAnchor = this.anchor && this.isAnchorReached &&
      this.isAtAnchor() && Math.abs(this.scrollY - this.nativeScrollY) <= ANCHOR_TOLERANCE;
    // Match the canonical anchored percentage shown by the badge once native
    // confirms it. Before ACK, use only the last native coordinate.
    const y = Math.min(scrollable, Math.max(0, confirmedAnchor ? this.scrollY : this.nativeScrollY));
    const position = confirmedAnchor ? this.anchor : findPositionAt(this.blockLayouts, y);
    if (!position) return null;
    const ratio = y / scrollable;
    return { position, ratio, pct: this.getBookPercent(ratio).toFixed(1) };
  }

  handleModalGrant = (e) => {
    this.props.onSeekStart?.();
    this.clearSeekHistory();
    this.seekEpoch = {};
    this.seekOrigin = this.captureSeekOrigin();
    this.isModalDragging = true;
    this.hasMomentum = false;
    this.modalTarget = null;
    this.releaseAnchor();
    clearTimeout(this.settleTimer);
    const currentThumbTop = this.getModalThumbTop();
    this.setState({ modalDragging: true, modalThumbTop: currentThumbTop });
    // Stop momentum
    if (this.listRef.current) {
      this.listRef.current.scrollToOffset({
        offset: this.scrollY,
        animated: false,
      });
    }
    this.modalDragStartThumbTop = currentThumbTop;
    this.modalLastThumbTop = currentThumbTop;
    this.modalDragStartY = e.nativeEvent.pageY;
  };

  handleModalMove = (e) => {
    if (!this.isModalDragging) return;
    const scrollable = this.getScrollable();
    if (!scrollable) return;
    const trackH = this.getModalTrackHeight();
    const maxTop = Math.max(0, trackH - MODAL_THUMB_H);
    if (!maxTop) return;
    const dy = e.nativeEvent.pageY - this.modalDragStartY;
    const nextThumbTop = Math.max(
      0,
      Math.min(this.modalDragStartThumbTop + dy, maxTop),
    );
    const targetRatio = nextThumbTop / maxTop;
    const targetOffset = targetRatio * scrollable;
    this.seekEpoch = {};
    if (
      Math.abs(nextThumbTop - this.modalDragStartThumbTop) > ANCHOR_TOLERANCE
    ) {
      // More than a tap: the reader chooses another place.
      this.partRead = null;
    }
    const materializedScrollable = Math.max(
      0,
      this.contentHeight - this.containerHeight,
    );

    if (this.listRef.current) {
      if (
        targetOffset <= materializedScrollable ||
        this.highestRenderedIndex >= this.estimatedHeights.length - 1
      ) {
        this.scrollY = targetOffset;
        this.requestedScrollY = targetOffset;
        this.modalTarget = { scrollY: targetOffset };
        this.listRef.current.scrollToOffset({
          offset: targetOffset,
          animated: false,
        });
      } else {
        let acc = this.contentHeight;
        let targetIndex = this.estimatedHeights.length - 1;
        for (
          let i = this.highestRenderedIndex + 1;
          i < this.estimatedHeights.length;
          i += 1
        ) {
          acc += this.estimatedHeights[i];
          if (acc >= targetOffset + this.containerHeight * 0.5) {
            targetIndex = i;
            break;
          }
        }
        // The end of the slider is the end of the page, not where its last
        // block starts.
        const place = targetRatio === 1 ? 1 : 0;
        this.modalTarget = { block: targetIndex, offset: place };
        this.listRef.current.scrollToIndex({
          index: targetIndex,
          animated: false,
          viewPosition: place,
        });
      }
    }
    this.modalLastThumbTop = nextThumbTop;
    this.syncPercentPill(targetRatio);
    this.setState({ modalThumbTop: nextThumbTop });
  };

  // The last scroll events can still be on their way or, on Android, be left
  // out. So the place is the one that the slider asked for.
  handleModalSettled() {
    this.isModalDragging = false;
    this.anchor = this.getCurrentPosition();
    this.modalTarget = null;
    this.reportPosition();
    // A place that was never rendered is looked for as when opening a novel.
    this.isAnchorReached =
      !this.anchor || Boolean(this.blockLayouts[this.anchor.block]);
    clearTimeout(this.anchorTimer);
    this.anchorTimer = setTimeout(this.keepAnchor, ANCHOR_RETRY_DELAY);
  }

  handleModalRelease = () => {
    if (!this.isModalDragging) return;
    const changed = this.modalTarget && Math.abs(this.modalLastThumbTop - this.modalDragStartThumbTop) > ANCHOR_TOLERANCE;
    this.seekUndo = this.props.menuOpen && changed ? this.seekOrigin : null;
    this.seekOrigin = null;
    this.handleModalSettled();
    this.setState({ modalDragging: false, seekUndo: this.seekUndo });
    this.syncPercentPill();
  };

  returnToSeekOrigin = (origin) => {
    if (!this.props.menuOpen || this.isModalDragging || !origin || origin !== this.seekUndo) return;
    this.clearSeekHistory();
    // Reuse the existing place-based restore path on a fresh FlatList; don't
    // send competing offset commands to a list still processing the old seek.
    this.clearTimers();
    this.setScrollIndicatorDragging(false);
    this.modalTarget = null;
    this.anchor = origin.position;
    this.partRead = null;
    this.isAnchorReached = false; // Force semantic-only write before new native ACK.
    this.reportPosition();
    this.startList(origin.position);
    // startList consumes the semantic anchor; measured percent must be from
    // the replacement list, not the one still displaying the sought place.
    this.pendingMeasurement = this.anchor;
    this.setState(({ listKey }) => ({
      listKey: listKey + 1, canSeek: false, modalDragging: false,
      modalThumbTop: 0, seekUndo: null, ...this.getStartState(),
    }), () => this.startRestoreTimer());
  };

  getSliderSide() {
    const { sliderSide } = this.props;
    return sliderSide === 'left' ? 'left' : 'right';
  }

  handleSliderAccessibilityAction = ({ nativeEvent }) => {
    const step = { increment: 0.05, decrement: -0.05 }[nativeEvent.actionName];
    if (!step || this.getModalTrackHeight() <= MODAL_THUMB_H || !this.getScrollable() || this.isModalDragging) return;
    this.handleModalGrant({ nativeEvent: { pageY: 0 } });
    this.handleModalMove({ nativeEvent: { pageY: step * (this.getModalTrackHeight() - MODAL_THUMB_H) } });
    this.handleModalRelease();
  };

  keyExtractor = (block) => block.key;

  renderBlock = ({ item: block, index }) => {
    if (index > this.highestRenderedIndex) {
      this.highestRenderedIndex = index;
    }
    this.prefetchAheadIllustMetadata(index);
    const {
      debugInfo,
      embeddedImages,
      maxWidth,
      renderNode,
      textComponentProps,
      TextComponent,
    } = this.props;

    if (block.type === 'image') {
      return (
        <NovelInlineImage
          debugInfo={debugInfo}
          imageId={block.imageId}
          imageKind={block.imageKind}
          pageNumber={block.pageNumber}
          embeddedImages={embeddedImages}
          maxWidth={maxWidth}
        />
      );
    }

    return (
      <NovelHtmlChunk
        value={block.value}
        maxWidth={maxWidth}
        renderNode={renderNode}
        textComponentProps={textComponentProps}
        TextComponent={TextComponent}
      />
    );
  };

  renderModalNav() {
    const { menuOpen, i18n } = this.props;
    const { modalDragging, modalThumbTop } = this.state;
    if (!menuOpen || this.state.isRestoring || !this.state.canSeek ||
        this.getModalTrackHeight() <= MODAL_THUMB_H) return null;
    const trackH = this.getModalTrackHeight();
    const side = this.getSliderSide();
    const insets = this.context || {};
    const pageRatio = Math.min(1, Math.max(0, modalThumbTop / (trackH - MODAL_THUMB_H)));
    const pagePct = Math.round(100 * pageRatio);
    const bookPct = this.getBookPercent(pageRatio).toFixed(1);
    const undo = this.state.seekUndo === this.seekUndo ? this.seekUndo : null;
    const undoLabel = undo && (i18n?.novelReturnToPercent || 'Return to {0}%').replace('{0}', undo.pct);
    return (
      <>
      <View
        testID="novel-progress-slider"
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={i18n?.novelPagePosition}
        accessibilityHint={i18n?.novelAdjustPagePosition}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        accessibilityValue={{
          min: 0,
          max: 100,
          now: pagePct,
          text: [i18n?.novelPagePosition, pagePct + '%', i18n?.novelReadingProgress, bookPct + '%']
            .filter(Boolean).join(' '),
        }}
        onAccessibilityAction={this.handleSliderAccessibilityAction}
        style={{
          position: 'absolute', width: 48, height: trackH, top: 100 + (insets.top || 0),
          [side]: insets[side] || 0, alignItems: 'center',
        }}
        onStartShouldSetResponder={() => true}
        onResponderGrant={this.handleModalGrant}
        onResponderMove={this.handleModalMove}
        onResponderRelease={this.handleModalRelease}
        onResponderTerminate={this.handleModalRelease}
      >
        <View
          style={{
            width: MODAL_TRACK_WIDTH,
            height: trackH,
            backgroundColor: 'rgba(120,120,120,0.8)',
            borderRadius: 2,
          }}
        >
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: -(MODAL_THUMB_W - MODAL_TRACK_WIDTH) / 2,
              top: modalThumbTop,
              width: MODAL_THUMB_W,
              height: MODAL_THUMB_H,
              backgroundColor: modalDragging ? '#e0f0ff' : '#ffffff',
              borderRadius: 14,
              transform: [{ scale: modalDragging ? 1.12 : 1 }],
              elevation: 6,
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: 0.4,
              shadowRadius: 8,
            }}
          />
        </View>
      </View>
      {modalDragging && (
        <View testID="novel-seek-feedback" pointerEvents="none" accessible={false}
          accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={[styles.percentPill, {
            top: 100 + (insets.top || 0) + modalThumbTop + MODAL_THUMB_H / 2 - 12,
            [side]: 50 + (insets[side] || 0), backgroundColor: '#333',
          }]}>
          <Text style={styles.percentPillText}>{bookPct}%</Text>
        </View>
      )}
      {!modalDragging && undo && (
        <Pressable testID="novel-seek-undo" accessibilityRole="button" accessibilityLabel={undoLabel}
          onPress={() => this.returnToSeekOrigin(undo)}
          style={{
            position: 'absolute', alignSelf: 'center', bottom: 48 + (insets.bottom || 0),
            minHeight: 44, paddingHorizontal: 16, justifyContent: 'center',
            borderRadius: 22, backgroundColor: '#333', zIndex: 81,
          }}>
          <Text style={{ color: '#fff' }}>{undoLabel}</Text>
        </Pressable>
      )}
      </>
    );
  }

  getListExtraData() {
    const { maxWidth, fontSize, lineHeight, embeddedImages } = this.props;
    if (
      !this.cachedListExtraData ||
      this.cachedListExtraData.maxWidth !== maxWidth ||
      this.cachedListExtraData.fontSize !== fontSize ||
      this.cachedListExtraData.lineHeight !== lineHeight ||
      this.cachedListExtraData.embeddedImages !== embeddedImages
    ) {
      this.cachedListExtraData = {
        maxWidth,
        fontSize,
        lineHeight,
        embeddedImages,
      };
    }
    return this.cachedListExtraData;
  }

  render() {
    return (
      <NovelPageContext.Provider value={this.cellContext}>
        {this.renderPage()}
      </NovelPageContext.Provider>
    );
  }

  getListEventProps() {
    if (this.listEventProps) return this.listEventProps;
    const lifetime = this.listLifetime;
    const handlers = {
      onScroll: this.handleScroll,
      onScrollBeginDrag: this.handleScrollBeginDrag,
      onScrollEndDrag: this.handleScrollEndDrag,
      onMomentumScrollBegin: this.handleMomentumScrollBegin,
      onMomentumScrollEnd: this.handleMomentumScrollEnd,
      onScrollToTop: this.handleScrollToTop,
      onContentSizeChange: this.handleContentSizeChange,
      onLayout: this.handleLayout,
      onTouchStart: this.handleTouchStart,
      onTouchEnd: this.handleTouchEnd,
      onScrollToIndexFailed: this.handleScrollToIndexFailed,
    };
    const guarded = {};
    Object.keys(handlers).forEach((name) => {
      guarded[name] = (...args) => {
        if (lifetime === this.listLifetime) return handlers[name](...args);
        return undefined;
      };
    });
    this.listEventProps = guarded;
    return guarded;
  }

  renderPage() {
    const { blocks } = this.props;
    const { isRestoring, listKey, numToRender } = this.state;

    return (
      <View style={{ flex: 1 }}>
        <FlatList
          key={listKey}
          ref={this.listRef}
          style={isRestoring ? [styles.list, styles.hidden] : styles.list}
          contentContainerStyle={styles.container}
          data={blocks}
          extraData={this.getListExtraData()}
          renderItem={this.renderBlock}
          CellRendererComponent={NovelBlockCell}
          keyExtractor={this.keyExtractor}
          ListFooterComponent={BottomInset}
          scrollEventThrottle={64}
          {...this.getListEventProps()}
          initialNumToRender={numToRender}
          maxToRenderPerBatch={3}
          updateCellsBatchingPeriod={isRestoring ? 0 : 50}
          windowSize={5}
          removeClippedSubviews={Platform.OS === 'android'}
          showsVerticalScrollIndicator={false}
        />
        {isRestoring && (
          <View
            style={StyleSheet.absoluteFill}
            onTouchStart={this.handleTouchStart}
            onTouchEnd={this.handleTouchEnd}
          >
            <Loader />
          </View>
        )}

        <ScrollIndicator
          ref={this.scrollIndicatorRef}
          side={this.getSliderSide()}
        />

        <PercentPill
          ref={this.pillRef}
          hidden={this.state.modalDragging && this.props.menuOpen}
          menuOpen={this.props.menuOpen}
          i18n={this.props.i18n}
          sliderSide={this.getSliderSide()}
          onToggleHeader={this.props.onToggleHeader}
        />
        {this.renderModalNav()}
      </View>
    );
  }
}

class NovelViewer extends Component {
  static contextType = NavigationContext;

  fenceRef = React.createRef();

  constructor(props) {
    super(props);
    const { items, index } = props;
    this.pageBlocksCache = new Map();
    this.cachedTextComponentPropsKey = null;
    this.cachedTextComponentProps = null;
    this.lastLinkPressTime = 0;
    this.state = {
      // eslint-disable-next-line react/no-unused-state
      index,
      routes: items.map((item, i) => ({
        key: i.toString(),
      })),
    };
  }

  componentDidMount() {
    // Menus belong to the reader, not the destination of a link. A screen
    // may stay mounted under another route and must not reopen its menu on return.
    this.unsubscribeBlur = this.context?.addListener?.('blur', this.hideMenu);
  }

  componentWillUnmount() {
    this.unsubscribeBlur?.();
  }

  hideMenu = () => {
    if (this.props.menuOpen) this.props.onHideMenu?.();
  };

  componentDidUpdate(prevProps) {
    const { index, items } = this.props;
    const { index: prevIndex, items: prevItems } = prevProps;
    if (items !== prevItems) {
      this.pageBlocksCache.clear();
    }
    if (index !== prevIndex) {
      // eslint-disable-next-line react/no-did-update-set-state
      this.setState({
        // eslint-disable-next-line react/no-unused-state
        index,
      });
    }
  }

  getMemoizedHtmlTextComponentProps = () => {
    const { fontSize, lineHeight } = this.props;
    const cacheKey = `${fontSize}-${lineHeight}`;
    if (this.cachedTextComponentPropsKey !== cacheKey) {
      this.cachedTextComponentPropsKey = cacheKey;
      this.cachedTextComponentProps = this.getHtmlTextComponentProps();
    }
    return this.cachedTextComponentProps;
  };

  getBlocksForPage = (sceneIndex, item) => {
    const cached = this.pageBlocksCache.get(sceneIndex);
    if (cached && cached.item === item) {
      return cached.blocks;
    }
    const blocks = splitHtmlIntoBlocks(item);
    this.pageBlocksCache.set(sceneIndex, { item, blocks });
    return blocks;
  };

  getHtmlTextComponentProps = (textProps = {}) => {
    const { fontSize, lineHeight } = this.props;
    const { style, ...restTextProps } = textProps;

    return {
      selectable: true,
      ...restTextProps,
      style: [
        {
          fontSize,
          lineHeight: fontSize * lineHeight,
        },
        style,
      ].filter(Boolean),
    };
  };

  renderInlineSafeTextContainer = (
    node,
    index,
    parent,
    defaultRenderer,
    textProps = {},
  ) => {
    const mergedTextProps = this.getHtmlTextComponentProps(textProps);
    const { style: textStyle, ...restTextProps } = mergedTextProps;

    if (node.children.length === 1 && node.children[0].type === 'text') {
      return (
        <Text key={index} style={textStyle} {...restTextProps}>
          {decodeHtmlText(node.children[0].data)}
        </Text>
      );
    }

    const renderedChildren = node.children.reduce(
      (children, child, childIndex) => {
        const childKey = `${index}-${childIndex}`;

        if (child.type === 'text') {
          children.push(decodeHtmlText(child.data));
          return children;
        }

        const renderedChild =
          this.handleRenderNode(
            child,
            childKey,
            node.children,
            node,
            defaultRenderer,
          ) || defaultRenderer([child], node);

        React.Children.toArray(renderedChild).forEach(
          (renderedEntry, renderedEntryIndex) => {
            const renderedKey = `${childKey}-${renderedEntryIndex}`;

            if (
              typeof renderedEntry === 'string' ||
              typeof renderedEntry === 'number'
            ) {
              children.push(renderedEntry);
              return;
            }

            if (!React.isValidElement(renderedEntry)) {
              return;
            }

            children.push(
              React.cloneElement(renderedEntry, {
                key: renderedEntry.key || renderedKey,
              }),
            );
          },
        );

        return children;
      },
      [],
    );

    return (
      <Text key={index} style={textStyle} {...restTextProps}>
        {renderedChildren}
      </Text>
    );
  };

  renderChapterNode = (node, index, parent, defaultRenderer) =>
    this.renderInlineSafeTextContainer(node, index, parent, defaultRenderer, {
      style: styles.novelChapter,
    });

  markLinkPress = () => {
    this.lastLinkPressTime = Date.now();
    this.hideMenu();
  };

  shouldIgnoreTap = () => Date.now() - this.lastLinkPressTime < 200;

  renderAnchorNode = (node, index, parent, defaultRenderer) => {
    const { href } = node.attribs || {};

    return this.renderInlineSafeTextContainer(
      node,
      index,
      parent,
      defaultRenderer,
      {
        onPress: href
          ? () => {
              this.markLinkPress();
              Linking.openURL(decodeHtmlText(href));
            }
          : undefined,
        style: styles.pageLink,
      },
    );
  };

  handleRenderNode = (node, index, siblings, parent, defaultRenderer) => {
    const { debugInfo, embeddedImages, onPressPageLink } = this.props;
    if (node.name === 'chapter') {
      return this.renderChapterNode(node, index, parent, defaultRenderer);
    }
    if (node.name === 'jump') {
      const { page } = node.attribs;
      return this.renderInlineSafeTextContainer(
        node,
        index,
        parent,
        defaultRenderer,
        {
          onPress: () => {
            this.markLinkPress();
            onPressPageLink(page);
          },
          style: styles.pageLink,
        },
      );
    }
    if (node.name === 'a') {
      return this.renderAnchorNode(node, index, parent, defaultRenderer);
    }
    if (node.name === 'px-image') {
      const imageId = node.attribs && node.attribs['data-illust-id'];
      const imageKind = node.attribs && node.attribs['data-image-kind'];
      const parsedPageNumber = parseInt(
        node.attribs && node.attribs['data-page-number'],
        10,
      );
      return (
        <NovelInlineImage
          key={index}
          inline
          debugInfo={debugInfo}
          imageId={imageId}
          imageKind={imageKind}
          pageNumber={Number.isNaN(parsedPageNumber) ? null : parsedPageNumber}
          embeddedImages={embeddedImages}
          maxWidth={this.getContentMaxWidth()}
        />
      );
    }
    // other nodes render by default renderer
    return undefined;
  };

  getContentMaxWidth = () => {
    const { windowWidth } = this.props;
    const width =
      typeof windowWidth === 'number' && windowWidth > 0
        ? windowWidth
        : Dimensions.get('window').width;
    return Math.max(100, width - 20);
  };

  handleOnPressOpenSettings = () => {
    const { openModal } = this.props;
    openModal(MODAL_TYPES.NOVEL_SETTINGS);
  };

  renderHtmlViewTextComponent = (props) => {
    // eslint-disable-next-line react/jsx-props-no-spreading
    return <Text {...props} />;
  };

  renderScene = ({ route }) => {
    const { routes } = this.state;
    const {
      novelId,
      items,
      fontSize,
      lineHeight,
      debugInfo,
      embeddedImages,
      sliderSide,
      menuOpen, onHideMenu, rightToLeft,
      onToggleHeader,
      openPosition,
      onPositionChange,
    } = this.props;
    const sceneIndex = routes.indexOf(route);
    const item = items[sceneIndex];
    const blocks = this.getBlocksForPage(sceneIndex, item);
    const maxWidth = this.getContentMaxWidth();
    const textComponentProps = this.getMemoizedHtmlTextComponentProps();

    return (
      <NovelPage
        key={`${novelId}-scene-${sceneIndex}`}
        sceneIndex={sceneIndex}
        blocks={blocks}
        openPosition={
          openPosition && openPosition.index === sceneIndex
            ? openPosition
            : null
        }
        onPositionChange={onPositionChange}
        onMeasuredProgress={this.props.index === sceneIndex ? this.props.onMeasuredProgress : undefined}
        onResumeReady={this.props.index === sceneIndex ? this.props.onResumeReady : undefined}
        onSeekStart={this.props.index === sceneIndex ? this.props.onSeekStart : undefined}
        afterScrollCommands={this.afterScrollCommands}
        fontSize={fontSize}
        lineHeight={lineHeight}
        debugInfo={debugInfo}
        embeddedImages={embeddedImages}
        maxWidth={maxWidth}
        windowHeight={this.props.windowHeight}
        i18n={this.props.i18n}
        renderNode={this.handleRenderNode}
        textComponentProps={textComponentProps}
        TextComponent={this.renderHtmlViewTextComponent}
        sliderSide={sliderSide}
        menuOpen={Boolean(menuOpen && this.props.index === sceneIndex)}
        onHideMenu={onHideMenu}
        rightToLeft={rightToLeft}
        pageCount={routes.length}
        onToggleHeader={this.props.index === sceneIndex ? onToggleHeader : undefined}
        shouldIgnoreTap={this.shouldIgnoreTap}
      />
    );
  };

  afterScrollCommands = (callback) =>
    this.fenceRef.current?.afterCommands(callback);

  getRenderScene = () => {
    const {
      windowWidth,
      windowHeight,
      items,
      fontSize,
      lineHeight,
      embeddedImages,
      sliderSide,
      menuOpen, index, rightToLeft,
      openPosition,
    } = this.props;
    const deps = [
      windowWidth,
      windowHeight,
      items,
      fontSize,
      lineHeight,
      embeddedImages,
      sliderSide,
      menuOpen, index, rightToLeft,
      openPosition,
    ];
    const changed =
      !this.cachedRenderScene ||
      !this.cachedRenderSceneDeps ||
      deps.some((dep, i) => dep !== this.cachedRenderSceneDeps[i]);
    if (changed) {
      this.cachedRenderSceneDeps = deps;
      this.cachedRenderScene = (sceneProps) => this.renderScene(sceneProps);
    }
    return this.cachedRenderScene;
  };

  renderTabBar = () => null;

  render() {
    const { onIndexChange } = this.props;
    return (
      <>
        <PXTabView
          navigationState={this.state}
          renderTabBar={this.renderTabBar}
          renderScene={this.getRenderScene()}
          onIndexChange={onIndexChange}
          lazyPreloadDistance={1}
        />
        <ScrollCommandFence ref={this.fenceRef} />
      </>
    );
  }
}

export default NovelViewer;
