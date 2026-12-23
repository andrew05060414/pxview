import React, { Component } from 'react';
import { Animated } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import * as Animatable from 'react-native-animatable';
import PXTouchable from './PXTouchable';
import { LIKE_BUTTON_ACTION_TYPES } from '../common/constants';

const AnimatableIcon = Animatable.createAnimatableComponent(Icon);

class BookmarkButton extends Component {
  constructor(props) {
    super(props);
    this.state = {
      scaleAnim: new Animated.Value(0),
    };
  }

  componentDidUpdate(prevProps) {
    const { item } = this.props;
    const { item: prevItem } = prevProps;
    // A tap has started the animation already; this is for a like that was
    // given somewhere else.
    if (item.is_bookmarked && !prevItem.is_bookmarked && !this.isAnimating) {
      this.animateBookmark();
    }
  }

  handleOnPress = () => {
    const { onPress, actionType } = this.props;
    if (actionType === LIKE_BUTTON_ACTION_TYPES.EDIT_LIKE) {
      this.handleOnLongPress();
    } else {
      this.animateBookmark();
      onPress();
    }
  };

  handleOnLongPress = () => {
    const { onLongPress } = this.props;
    onLongPress();
  };

  animateBookmark = () => {
    const { scaleAnim } = this.state;
    this.isAnimating = true;
    Animated.spring(scaleAnim, {
      toValue: 1,
      friction: 3,
      useNativeDriver: true,
    }).start(() => {
      scaleAnim.setValue(0);
      this.isAnimating = false;
    });
  };

  render() {
    const { item, size, onLongPress } = this.props;
    const { scaleAnim } = this.state;
    const color = item.is_bookmarked
      ? 'rgb(255,102,102)'
      : 'rgb(210, 212, 216)';
    const scale = scaleAnim.interpolate({
      inputRange: [0, 0.5, 1],
      outputRange: [1, 0.8, 1],
    });
    return (
      <PXTouchable
        hitSlop={{ top: 20, left: 20, bottom: 20, right: 20 }}
        onPress={this.handleOnPress}
        onLongPress={onLongPress}
      >
        <AnimatableIcon
          name="favorite"
          style={{
            color,
            transform: [
              {
                scale,
              },
            ],
          }}
          size={size || 24}
        />
      </PXTouchable>
    );
  }
}

export default BookmarkButton;
