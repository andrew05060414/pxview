import React, { Component } from 'react';
import {
  View,
  Platform,
  TouchableWithoutFeedback,
  StyleSheet,
} from 'react-native';
import { connect } from 'react-redux';
import { useIsFocused } from '@react-navigation/native';
import RNFetchBlob from 'react-native-blob-util';
import { unzip } from 'react-native-zip-archive';
import UgoiraView from './UgoiraView';
import PXCacheImage from './PXCacheImage';
import Loader from './Loader';
import OverlayPlayIcon from './OverlayPlayIcon';
import withWindowWidth from './withWindowWidth';
import * as ugoiraMetaActionCreators from '../common/actions/ugoiraMeta';
import { globalStyleVariables } from '../styles';

const styles = StyleSheet.create({
  imageContainer: {
    backgroundColor: globalStyleVariables.BACKGROUND_COLOR,
    justifyContent: 'center',
    alignItems: 'center',
  },
  image: {
    resizeMode: 'contain',
  },
});

const MAX_EXTRACTED_UGOIRA = 30;
// Not their ids, as the same ugoira can be open on two screens.
const mountedViews = new Set();

const deleteOldFrames = async () => {
  const { fs } = RNFetchBlob;
  try {
    const directories = await fs.lstat(`${fs.dirs.CacheDir}/pxviewr/ugoira`);
    const mountedIds = new Set(
      Array.from(mountedViews, ({ props }) => props.item.id.toString()),
    );
    await Promise.all(
      directories
        .sort((a, b) => b.lastModified - a.lastModified)
        .slice(MAX_EXTRACTED_UGOIRA)
        // Pages further down the navigation stack still show their frames.
        .filter(({ filename }) => !mountedIds.has(filename))
        .map(({ path }) => fs.unlink(path)),
    );
  } catch (err) {
    // tried again after the next extraction
  }
};

class UgoiraViewTouchable extends Component {
  constructor(props) {
    super(props);
    this.state = {
      ugoiraPath: null,
      isDownloadingZip: false,
      isStartPlaying: false,
    };
  }

  componentDidMount() {
    mountedViews.add(this);
  }

  componentDidUpdate(prevProps) {
    const { ugoiraMeta: prevUgoiraMeta } = prevProps;
    const { ugoiraMeta } = this.props;
    // Compare the item and not `loaded`, which is also set by a failed request
    // and therefore does not change when a retry succeeds.
    if (
      prevUgoiraMeta &&
      ugoiraMeta &&
      ugoiraMeta.item !== prevUgoiraMeta.item &&
      ugoiraMeta.item &&
      ugoiraMeta.item.zipUrl &&
      ugoiraMeta.item.frames &&
      ugoiraMeta.item.frames.length
    ) {
      this.downloadZip();
    } else if (
      ugoiraMeta &&
      ugoiraMeta !== prevUgoiraMeta &&
      !ugoiraMeta.loading &&
      !ugoiraMeta.item
    ) {
      // failed: show the play button again, so that the next tap can retry
      // eslint-disable-next-line react/no-did-update-set-state
      this.setState({ isStartPlaying: false });
    }
  }

  hasAllFrames = async (ugoiraPath, frames) => {
    try {
      const files = await RNFetchBlob.fs.ls(ugoiraPath);
      return frames.every(({ file }) => files.includes(file));
    } catch (err) {
      return false;
    }
  };

  downloadZip = async () => {
    const {
      item: { id },
      ugoiraMeta,
    } = this.props;
    const { zipUrl, frames } = ugoiraMeta.item;
    const { fs } = RNFetchBlob;
    const ugoiraPath = `${fs.dirs.CacheDir}/pxviewr/ugoira/${id}`;
    const downloadPath = `${fs.dirs.CacheDir}/pxviewr/ugoira_zip/${zipUrl
      .split('/')
      .pop()}`;
    this.setState({ isDownloadingZip: true });
    try {
      if (!(await this.hasAllFrames(ugoiraPath, frames))) {
        if (this.unmounting) {
          return;
        }
        // An extraction that was cut short leaves some of the frames behind.
        await fs.unlink(ugoiraPath).catch(() => {});
        this.task = RNFetchBlob.config({
          fileCache: true,
          appendExt: 'zip',
          key: zipUrl,
          path: downloadPath,
        }).fetch('GET', zipUrl, {
          referer: 'https://www.pixiv.net',
        });
        const res = await this.task;
        try {
          const { status } = res.info();
          if (status !== 200) {
            throw new Error(`HTTP ${status}`);
          }
          if (this.unmounting) {
            return;
          }
          await unzip(res.path(), ugoiraPath);
          deleteOldFrames();
        } finally {
          // the zip is not needed once extracted, and useless when it failed
          res.flush();
        }
      }
      if (!this.unmounting) {
        this.setState({ ugoiraPath, isDownloadingZip: false });
      }
    } catch (err) {
      if (!this.unmounting) {
        // show the play button again, so that the next tap can retry
        this.setState({ isDownloadingZip: false, isStartPlaying: false });
      }
    }
  };

  componentWillUnmount() {
    this.unmounting = true;
    mountedViews.delete(this);
    if (this.task) {
      this.task.cancel();
    }
  }

  fetchUgoiraMetaOrToggleAnimation = () => {
    const { item, ugoiraMeta, fetchUgoiraMeta } = this.props;
    const { ugoiraPath, isStartPlaying } = this.state;
    if (!isStartPlaying) {
      this.setState({
        isStartPlaying: true,
      });
    }
    // `item` is missing until a request succeeds; `loaded` is true after a
    // failed one as well.
    if (!ugoiraMeta || !ugoiraMeta.item) {
      fetchUgoiraMeta(item.id);
    } else {
      const { zipUrl, frames } = ugoiraMeta.item;
      if (ugoiraPath) {
        if (zipUrl && frames && frames.length) {
          this.setState((state) => ({
            paused: !state.paused,
          }));
        }
      } else {
        // when ugoiraMeta is cached
        this.downloadZip();
      }
    }
  };

  render() {
    const { item, ugoiraMeta, windowWidth, isFocused, isCurrentPage } =
      this.props;
    const { ugoiraPath, isDownloadingZip, isStartPlaying, paused } = this.state;
    const winW = windowWidth || globalStyleVariables.getWindowWidth();
    const width = item.width > winW ? winW : item.width;
    const height = Math.floor((winW * item.height) / item.width);
    return (
      <TouchableWithoutFeedback
        onPress={this.fetchUgoiraMetaOrToggleAnimation}
        disabled={(ugoiraMeta && ugoiraMeta.loading) || isDownloadingZip}
      >
        <View
          style={[
            styles.imageContainer,
            {
              width: winW,
              height,
            },
          ]}
        >
          {ugoiraPath ? (
            <UgoiraView
              images={ugoiraMeta.item.frames.map((frame) => ({
                uri:
                  Platform.OS === 'android'
                    ? `file://${ugoiraPath}/${frame.file}`
                    : `${ugoiraPath}/${frame.file}`,
                delay: frame.delay,
              }))}
              paused={paused || !isFocused || !isCurrentPage}
              width={width}
              height={height}
              resizeMode="contain"
            />
          ) : (
            <PXCacheImage
              uri={item.image_urls.medium}
              width={width}
              height={height}
              style={styles.image}
            />
          )}
          {((ugoiraMeta && ugoiraMeta.loading) || isDownloadingZip) && (
            <Loader absolutePosition />
          )}
          {!isStartPlaying && <OverlayPlayIcon />}
        </View>
      </TouchableWithoutFeedback>
    );
  }
}

const UgoiraViewTouchableContainer = withWindowWidth(
  connect((state, props) => {
    const { ugoiraMeta } = state;
    const { item } = props;
    return {
      ugoiraMeta: ugoiraMeta[item.id],
    };
  }, ugoiraMetaActionCreators)(UgoiraViewTouchable),
);

export default (props) => {
  const isFocused = useIsFocused();
  return (
    <UgoiraViewTouchableContainer
      // eslint-disable-next-line react/jsx-props-no-spreading
      {...props}
      isFocused={isFocused}
    />
  );
};
