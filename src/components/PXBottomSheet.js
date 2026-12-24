import React, { Component } from 'react';
import {
  StyleSheet,
  View,
  TouchableWithoutFeedback,
  Animated,
} from 'react-native';
import { withTheme } from 'react-native-paper';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import ScreenModal from './ScreenModal';
import GlassView from './GlassView';
import HAS_LIQUID_GLASS from '../common/helpers/liquidGlass';
import { globalStyleVariables } from '../styles';

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  innerContainer: {
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  content: {
    flexShrink: 1,
  },
  containerOnGlass: {
    backgroundColor: 'rgba(0, 0, 0, 0.25)',
  },
  sheetOnGlass: {
    marginHorizontal: 8,
  },
  glass: {
    flexShrink: 1,
    borderRadius: 32,
    overflow: 'hidden',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
});

class PXBottomSheet extends Component {
  static contextType = SafeAreaInsetsContext;

  static defaultProps = {
    duration: 300,
    height: null,
  };

  constructor(props) {
    super(props);
    this.state = {
      animatedHeight: new Animated.Value(0),
      modalVisible: false,
    };
  }

  componentDidUpdate(prevProps) {
    const { visible } = this.props;
    const { visible: prevVisible } = prevProps;
    if (visible !== null && visible !== prevVisible) {
      this.setModalVisible(visible);
    }
  }

  setModalVisible = (visible) => {
    const { height, duration } = this.props;
    const { modalVisible, animatedHeight } = this.state;
    if (visible && !modalVisible) {
      this.setState({ modalVisible: visible });
      const resolvedHeight =
        height != null
          ? height
          : globalStyleVariables.getWindowHeight() -
            globalStyleVariables.APPBAR_HEIGHT -
            globalStyleVariables.getStatusBarHeight(this.context);
      Animated.timing(animatedHeight, {
        toValue: resolvedHeight,
        duration,
        useNativeDriver: false,
      }).start();
    } else if (!visible && modalVisible) {
      Animated.timing(animatedHeight, {
        toValue: 0,
        duration,
        useNativeDriver: false,
      }).start(() => {
        this.setState({ modalVisible: visible });
      });
    }
  };

  handleOnCloseModal = () => {
    const { onCancel } = this.props;
    // The parent owns `visible`; closing behind its back would leave it true
    // and the next open would change nothing.
    if (onCancel) {
      onCancel();
    } else {
      this.setModalVisible(false);
    }
  };

  render() {
    const { children, onCancel, theme } = this.props;
    const { animatedHeight, modalVisible } = this.state;
    const bottomInset = this.context?.bottom || 0;
    const content = (
      <TouchableWithoutFeedback>
        <View style={styles.content}>{children}</View>
      </TouchableWithoutFeedback>
    );
    return (
      <ScreenModal
        transparent
        visible={modalVisible}
        onRequestClose={this.handleOnCloseModal}
        // glass that fades in with its parent can stay undrawn
        animationType={HAS_LIQUID_GLASS ? 'none' : 'fade'}
        supportedOrientations={[
          'portrait',
          'portrait-upside-down',
          'landscape',
          'landscape-left',
          'landscape-right',
        ]}
      >
        <TouchableWithoutFeedback onPress={onCancel}>
          <View
            style={[
              styles.container,
              HAS_LIQUID_GLASS && styles.containerOnGlass,
            ]}
          >
            <Animated.View
              style={[
                HAS_LIQUID_GLASS
                  ? [
                      styles.sheetOnGlass,
                      { marginBottom: Math.max(8, bottomInset) },
                    ]
                  : [
                      styles.innerContainer,
                      {
                        // A Modal draws under the navigation bar and home indicator
                        paddingBottom: 8 + bottomInset,
                        backgroundColor: theme.colors.background,
                      },
                    ],
                { maxHeight: animatedHeight },
              ]}
            >
              {HAS_LIQUID_GLASS ? (
                <GlassView style={styles.glass}>{content}</GlassView>
              ) : (
                content
              )}
            </Animated.View>
          </View>
        </TouchableWithoutFeedback>
      </ScreenModal>
    );
  }
}

export default withTheme(PXBottomSheet);
