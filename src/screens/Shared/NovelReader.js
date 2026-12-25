import React, { Component } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { connect } from 'react-redux';
import { bindActionCreators } from 'redux';
import { withTheme, Button } from 'react-native-paper';
import NovelViewer from '../../components/NovelViewer';
import PXHeader from '../../components/PXHeader';
import { TopFade } from '../../components/FloatingTop';
import HAS_LIQUID_GLASS from '../../common/helpers/liquidGlass';
import HeaderTextTitle from '../../components/HeaderTextTitle';
import HeaderSettingsButton from '../../components/HeaderSettingsButton';
import GlassFab from '../../components/GlassFab';
import BookmarkNovelButton from '../../components/BookmarkNovelButton';
import Loader from '../../components/Loader';
import EmptyStateView from '../../components/EmptyStateView';
import withWindowWidth from '../../components/withWindowWidth';
import { connectLocalization } from '../../components/Localization';
import * as novelTextActionCreators from '../../common/actions/novelText';
import * as novelDetailActionCreators from '../../common/actions/novelDetail';
import * as modalActionCreators from '../../common/actions/modal';
import { makeGetParsedNovelText } from '../../common/selectors';
import { MODAL_TYPES, READING_DIRECTION_TYPES } from '../../common/constants';
import { READING_PROGRESS } from '../../common/constants/actionTypes';
import { bookProgress, hasBookAnchor, readBookInfo, displayPercent } from '../../common/helpers/bookProgress';
import { TOP_OF_PAGE } from '../../common/helpers/novelReadingPosition';
import { globalStyles } from '../../styles';

const FLOATING_BOOKMARK_SIZE = 48;
// NovelViewer's PercentPill sits at bottom 24 and is ~24px tall, so 64 leaves
// a clear gap above it; safe-area insets (edge-to-edge nav bar, home
// indicator, landscape notch) are added on top at render time.
export const FLOATING_BOOKMARK_RIGHT = 16;
export const FLOATING_BOOKMARK_BOTTOM = 64;

const styles = StyleSheet.create({
  resumeHint: {
    position: 'absolute', left: 16, right: 16, bottom: 88, zIndex: 120,
    paddingHorizontal: 16, paddingVertical: 8, backgroundColor: '#262626',
    borderRadius: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  resumeText: { color: 'white', flexShrink: 1 },
  restartAction: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  floatingHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 100,
    elevation: 6,
  },
  headerRightContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  floatingBookmarkContainer: {
    position: 'absolute',
    zIndex: 100,
  },
  floatingBookmarkButton: {
    width: FLOATING_BOOKMARK_SIZE,
    height: FLOATING_BOOKMARK_SIZE,
    borderRadius: FLOATING_BOOKMARK_SIZE / 2,
    // Dark disc (same family as the percent pill / dark header) so both the
    // grey (rgb(210,212,216)) and red (rgb(255,102,102)) heart icons keep
    // >=3:1 contrast on light and dark reading backgrounds; the hairline border
    // keeps the disc edge readable on the dark background.
    backgroundColor: 'rgba(30, 30, 30, 0.85)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
  },
  floatingBookmarkButtonPressed: {
    opacity: 0.7,
  },
});

// The pages are listed in reverse for right to left. Turns a page in reading
// order into its list index, and a list index back into the page.
const mirrorForDirection = (value, pageCount, novelReadingDirection) =>
  novelReadingDirection === READING_DIRECTION_TYPES.RIGHT_TO_LEFT
    ? pageCount - 1 - value
    : value;

export const resolveInitialNovelPageIndex = ({
  parsedNovelText,
  savedPage,
  savedPageIndex,
  novelReadingDirection,
}) => {
  if (!Array.isArray(parsedNovelText) || parsedNovelText.length === 0) {
    return 0;
  }
  const pageCount = parsedNovelText.length;
  const clamp = (value) =>
    Math.min(Math.max(Math.trunc(value), 0), pageCount - 1);
  // Older versions saved the list index instead of the page.
  if (!Number.isFinite(savedPage) && Number.isFinite(savedPageIndex)) {
    return clamp(savedPageIndex);
  }
  return mirrorForDirection(
    Number.isFinite(savedPage) ? clamp(savedPage) : 0,
    pageCount,
    novelReadingDirection,
  );
};

// The page and the place on it where the reader stopped. A page that is gone
// has no such place, the last one is then opened at its top.
const getOpenState = (props) => {
  const { parsedNovelText, savedPage, savedBlock, savedOffset } = props;
  const index = resolveInitialNovelPageIndex(props);
  const hasSavedPage = parsedNovelText && savedPage < parsedNovelText.length;
  return {
    index,
    openPosition: {
      index,
      block: (hasSavedPage && savedBlock) || 0,
      offset: (hasSavedPage && savedOffset) || 0,
    },
  };
};

class NovelReader extends Component {
  constructor(props) {
    super(props);
    this.state = {
      ...getOpenState(props),
      hasText: Boolean(props.parsedNovelText),
      showHeader: false,
    };
    // Where each page was left, by its index in the list.
    this.positions = {};
    this.session = 0;
    this.generation = props.progressGeneration;
    this.canShowResume = (hasBookAnchor({ page: props.savedPage, pageIndex: props.savedPageIndex }) || Boolean(props.bookInfo?.tenths))
      && !(props.savedPage === 0 && !props.savedBlock && !props.savedOffset && !props.bookInfo?.tenths);
    this.initialInfo = props.bookInfo;
    this.bindSessionCallbacks();
  }

  componentDidUpdate(prevProps) {
    // Re-reading another work does not invalidate this work's active session.
    // A globally cleared or already obsolete session remains fenced.
    if (this.props.progressGeneration === this.generation + 1 &&
        prevProps.progressGeneration === this.generation && this.props.singleReset &&
        this.props.singleReset !== String(this.props.novelId)) {
      this.generation = this.props.progressGeneration;
    }
  }

  componentWillUnmount() {
    clearTimeout(this.hintTimer);
  }

  // Old pages can flush native scroll/position events while being unmounted.
  // A restart swaps the whole viewer and fences those callbacks at the source.
  bindSessionCallbacks() {
    const session = this.session;
    this.positionCallback = (index, pos, sample) => {
      if (session === this.session) this.handleOnPositionChange(index, pos, sample);
    };
    this.measurementCallback = (index, sample) => {
      if (session === this.session && index === this.state.index && this.props.parsedNovelText) {
        this.saveProgress(index, sample, true);
      }
    };
    this.indexCallback = (index) => {
      if (session === this.session) this.handleOnIndexChange(index);
    };
  }

  handleResumeReady = (index) => {
    if (!this.canShowResume || index !== this.state.index ||
        this.generation !== this.props.progressGeneration) return;
    this.canShowResume = false;
    this.setState({ resumeHint: true });
    this.hintTimer = setTimeout(() => this.setState({ resumeHint: false }), 3000);
  };

  handleSeekStart = () => {
    if (this.generation !== this.props.progressGeneration) return;
    clearTimeout(this.hintTimer);
    this.canShowResume = false;
    if (this.state.resumeHint) this.setState({ resumeHint: false });
  };

  handleRestart = () => {
    if (this.generation !== this.props.progressGeneration) return;
    clearTimeout(this.hintTimer);
    this.canShowResume = false;
    this.session += 1;
    this.bindSessionCallbacks();
    this.positions = {};
    this.generation += 1;
    this.props.dispatch({ type: READING_PROGRESS.CLEAR, payload: { novelId: this.props.novelId } });
    const index = mirrorForDirection(0, this.props.parsedNovelText.length, this.props.novelReadingDirection);
    this.setState({ index, openPosition: { index, ...TOP_OF_PAGE }, resumeHint: false });
  };

  // The viewer has to start on the right page, so not after its first render.
  static getDerivedStateFromProps(props, state) {
    const hasText = Boolean(props.parsedNovelText);
    if (hasText === state.hasText) {
      return null;
    }
    return hasText ? { hasText, ...getOpenState(props) } : { hasText };
  }

  componentDidMount() {
    const { fetchNovelText, clearNovelText, novelText, novelId } = this.props;
    if (!novelText || !novelText.text) {
      clearNovelText(novelId);
      fetchNovelText(novelId);
    } else if (novelText.embeddedImagesIncomplete) {
      fetchNovelText(novelId, true);
    }
    this.fetchMissingNovelItem();
  }

  // The heart needs the novel itself to know and to change its like state.
  fetchMissingNovelItem = () => {
    const { fetchNovelDetail, novelItem, novelId } = this.props;
    if (!novelItem) {
      fetchNovelDetail(novelId);
    }
  };

  handleOnRetry = () => {
    const { fetchNovelText, clearNovelText, novelId } = this.props;
    clearNovelText(novelId);
    fetchNovelText(novelId);
    this.fetchMissingNovelItem();
  };

  getPagePosition(index) {
    const { openPosition } = this.state;
    return (
      this.positions[index] ||
      (openPosition.index === index ? openPosition : TOP_OF_PAGE)
    );
  }

  saveProgress(index, sample = null, measurementOnly = false) {
    const {
      novelId,
      novelReadingDirection,
      parsedNovelText,
      savedPage,
      savedPageIndex,
      savedBlock,
      savedOffset,
      dispatch,
    } = this.props;
    if (this.generation !== this.props.progressGeneration) return;
    const { block, offset } = this.getPagePosition(index);
    const page = mirrorForDirection(
      index,
      parsedNovelText.length,
      novelReadingDirection,
    );
    const hasSaved =
      Number.isFinite(savedPage) || Number.isFinite(savedPageIndex);
    const samePlace = page === (hasSaved ? savedPage : 0) &&
      block === (savedBlock || 0) && offset === (savedOffset || 0);
    // A measurement is display-only; it must never replace a legacy/list-index
    // or content anchor, even for a page that now fits on the screen.
    const ratio = sample?.ratio ?? (!samePlace && !block && !offset ? 0 : null);
    const info = bookProgress(page, parsedNovelText.length, ratio, sample?.end, sample?.measured);
    const unchangedInfo = !info || (this.props.bookInfo?.tenths === info.tenths &&
      this.props.bookInfo?.completed === info.completed);
    if ((samePlace || measurementOnly) && unchangedInfo) return;
    dispatch({
      type: samePlace || measurementOnly ? READING_PROGRESS.EDIT : READING_PROGRESS.SET,
      meta: { generation: this.generation,
        bookInfo: { ...(info || { tenths: null, completed: false }), updatedAt: Date.now() } },
      payload: {
        novelId,
        page,
        ...(block || offset ? { block, offset } : null),
      },
    });
  }

  handleOnPositionChange = (index, position, sample) => {
    this.positions[index] = position;
    // The pages next to the shown one are mounted too.
    if (index === this.state.index && this.props.parsedNovelText) {
      this.saveProgress(index, sample);
    }
  };

  handleOnIndexChange = (index) => {
    if (index !== this.state.index) this.canShowResume = false;
    this.setState({ index });
    this.saveProgress(index);
  };

  handleOnPressPageLink = (page) => {
    const { novelReadingDirection, parsedNovelText } = this.props;
    const parsedPage = parseInt(page, 10);
    if (Number.isNaN(parsedPage)) {
      return;
    }
    const targetPage = Math.min(
      Math.max(parsedPage, 1),
      parsedNovelText.length,
    );
    const index = mirrorForDirection(
      targetPage - 1,
      parsedNovelText.length,
      novelReadingDirection,
    );
    // The page shown so far is no longer the one that was opened.
    this.positions[this.state.index] = this.getPagePosition(this.state.index);
    const openPosition = { index, ...TOP_OF_PAGE };
    this.positions[index] = openPosition;
    this.setState({ openPosition });
    this.handleOnIndexChange(index);
  };

  handleOnPressOpenSettings = () => {
    const { openModal } = this.props;
    openModal(MODAL_TYPES.NOVEL_SETTINGS);
  };

  handleToggleHeader = () => {
    this.setState((prevState) => ({
      showHeader: !prevState.showHeader,
    }));
  };

  handleHideHeader = () => {
    this.setState({ showHeader: false });
  };

  renderHeaderTitle = () => {
    const { parsedNovelText, novelReadingDirection } = this.props;
    const { index } = this.state;
    return (
      <HeaderTextTitle>
        {`${
          novelReadingDirection === READING_DIRECTION_TYPES.RIGHT_TO_LEFT
            ? parsedNovelText.length - index
            : index + 1
        }/${parsedNovelText.length}`}
      </HeaderTextTitle>
    );
  };

  renderHeaderRight = () => (
    <View style={styles.headerRightContainer}>
      <HeaderSettingsButton onPress={this.handleOnPressOpenSettings} />
    </View>
  );

  renderFloatingBookmark = (insets) => {
    const { novelItem, i18n } = this.props;
    const safeInsets = insets || {};
    const bottom = FLOATING_BOOKMARK_BOTTOM + (safeInsets.bottom || 0);
    const right = FLOATING_BOOKMARK_RIGHT + (safeInsets.right || 0);
    const isBookmarked = Boolean(novelItem.is_bookmarked);
    const label = isBookmarked
      ? (i18n && i18n.likeRemove) || 'Remove like'
      : (i18n && i18n.likeAdd) || 'Add like';
    return (
      <View
        testID="novel-reader-floating-bookmark"
        pointerEvents="box-none"
        style={[styles.floatingBookmarkContainer, { bottom, right }]}
      >
        <BookmarkNovelButton
          item={novelItem}
          size={24}
          render={({ onPress, onLongPress, renderButton }) =>
            HAS_LIQUID_GLASS ? (
              <GlassFab
                testID="novel-reader-floating-bookmark-button"
                accessibilityLabel={label}
                accessibilityState={{ selected: isBookmarked }}
                onPress={onPress}
                onLongPress={onLongPress}
              >
                {renderButton()}
              </GlassFab>
            ) : (
              <Pressable
                testID="novel-reader-floating-bookmark-button"
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ selected: isBookmarked }}
                onPress={onPress}
                onLongPress={onLongPress}
                style={({ pressed }) => [
                  styles.floatingBookmarkButton,
                  pressed && styles.floatingBookmarkButtonPressed,
                ]}
              >
                {/* The inner icon touchable (20px hitSlop, no feedback) would
                  swallow every tap on the disc; make the Pressable the single
                  target. Its onPress routes through the icon's own handler. */}
                <View pointerEvents="none">{renderButton()}</View>
              </Pressable>
            )
          }
        />
      </View>
    );
  };

  render() {
    const {
      novelId,
      novelText,
      parsedNovelText,
      novelItem,
      novelSettings: { fontSize, lineHeight },
      i18n,
      theme,
    } = this.props;
    const { index, openPosition, showHeader } = this.state;
    const hasCachedText = Boolean(novelText && novelText.text);
    const isLoading =
      (!hasCachedText &&
        (!novelText || !novelText.loaded || novelText.loading)) ||
      (parsedNovelText && index === null);
    const isErrorOrEmpty =
      !isLoading && (!parsedNovelText || !parsedNovelText.length);
    const isHeaderVisible = showHeader || isLoading || isErrorOrEmpty;

    return (
      <View
        style={[
          globalStyles.container,
          { backgroundColor: theme.colors.background },
        ]}
      >
        {isLoading && <Loader />}
        {isErrorOrEmpty && (
          <EmptyStateView
            iconName="book-open"
            iconType="feather"
            title={i18n.novelLoadError}
            actionButton={
              <Button mode="contained" onPress={this.handleOnRetry}>
                {i18n.retry}
              </Button>
            }
          />
        )}
        {parsedNovelText && index !== null && !isErrorOrEmpty && (
          <NovelViewer
            key={this.session}
            novelId={novelId}
            items={parsedNovelText}
            debugInfo={novelText && novelText.debugInfo}
            embeddedImages={novelText && novelText.embeddedImages}
            index={index}
            openPosition={openPosition}
            onPositionChange={this.positionCallback}
            onMeasuredProgress={this.measurementCallback}
            onResumeReady={this.handleResumeReady}
            onSeekStart={this.handleSeekStart}
            fontSize={fontSize}
            lineHeight={lineHeight}
            windowWidth={this.props.windowWidth}
            windowHeight={this.props.windowHeight}
            onIndexChange={this.indexCallback}
            onPressPageLink={this.handleOnPressPageLink}
            onToggleHeader={this.handleToggleHeader}
            sliderSide={this.props.sliderSide}
            menuOpen={showHeader}
            onHideMenu={this.handleHideHeader}
            rightToLeft={this.props.novelReadingDirection === READING_DIRECTION_TYPES.RIGHT_TO_LEFT}
            i18n={i18n}
          />
        )}
        {this.state.resumeHint && this.generation === this.props.progressGeneration && (
          <View testID="novel-resume-hint" style={styles.resumeHint}>
            <Text accessibilityLiveRegion="polite" style={styles.resumeText}>
              {i18n?.novelResumed}{this.initialInfo?.tenths != null ? ` · ${displayPercent(this.initialInfo)}%` : ''}
            </Text>
            <Pressable testID="novel-restart" accessibilityRole="button" style={styles.restartAction} onPress={this.handleRestart}>
              <Text style={styles.resumeText}>{i18n?.novelFromBeginning}</Text>
            </Pressable>
          </View>
        )}
        {isHeaderVisible && (
          <View style={styles.floatingHeader}>
            {HAS_LIQUID_GLASS && <TopFade />}
            <PXHeader
              darkTheme
              withShadow
              showBackButton
              headerTitle={parsedNovelText && this.renderHeaderTitle()}
              headerRight={this.renderHeaderRight()}
            />
          </View>
        )}
        {isHeaderVisible && !isLoading && !isErrorOrEmpty && novelItem && (
          <SafeAreaInsetsContext.Consumer>
            {this.renderFloatingBookmark}
          </SafeAreaInsetsContext.Consumer>
        )}
      </View>
    );
  }
}

export default withWindowWidth(
  withTheme(
    connectLocalization(
      connect(
        () => {
          const getParsedNovelText = makeGetParsedNovelText();
          return (state, props) => {
            const {
              entities,
              novelText,
              novelSettings,
              readingSettings,
              readingProgress,
            } = state;
            const parsedNovelText = getParsedNovelText(state, props);
            const novelId = props.novelId || props.route.params.novelId;
            const novelItem =
              entities && entities.novels && entities.novels[novelId];
            const progress = readingProgress[novelId] || {};
            return {
              novelText: novelText[novelId],
              novelId,
              novelItem,
              parsedNovelText,
              novelSettings,
              novelReadingDirection: readingSettings.novelReadingDirection,
              sliderSide: readingSettings.sliderSide || 'right',
              progressGeneration: state.readingProgressInfo?.generation ?? 0,
              singleReset: state.readingProgressInfo?.singleReset,
              bookInfo: readBookInfo(state.readingProgressInfo?.byId?.[novelId]),
              savedPage: progress.page,
              savedPageIndex: progress.pageIndex,
              savedBlock: progress.block,
              savedOffset: progress.offset,
            };
          };
        },
        (dispatch) => ({
          dispatch,
          ...bindActionCreators(
            {
              ...novelTextActionCreators,
              ...novelDetailActionCreators,
              ...modalActionCreators,
            },
            dispatch,
          ),
        }),
      )(NovelReader),
    ),
  ),
);
