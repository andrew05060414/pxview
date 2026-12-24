import React, { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { withTheme } from 'react-native-paper';
import { globalStyleVariables } from '../styles';

const DOT_COUNT = 3;
const DOT_SIZE = 10;
const STAGGER_DELAY_MS = 160;
const HALF_CYCLE_MS = 320;
const REST_DELAY_MS = 240;
const CYCLE_MS =
  (DOT_COUNT - 1) * STAGGER_DELAY_MS + 2 * HALF_CYCLE_MS + REST_DELAY_MS;
const MIN_LEVEL = 0.35;
const EASING_STEPS = 8;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  absolutePosition: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: DOT_SIZE,
    height: DOT_SIZE,
    borderRadius: DOT_SIZE / 2,
    marginHorizontal: 4,
  },
});

// The scale and opacity of a dot, which rises and falls once per cycle. The
// Android and iOS native drivers ignore the `easing` of an interpolation, so
// it is sampled.
const getDotLevel = (progress, dotIndex) => {
  const ease = Easing.inOut(Easing.ease);
  const inputRange = [];
  const outputRange = [];
  for (let step = 0; step <= 2 * EASING_STEPS; step += 1) {
    const time =
      dotIndex * STAGGER_DELAY_MS + (step / EASING_STEPS) * HALF_CYCLE_MS;
    const height = 1 - Math.abs(step / EASING_STEPS - 1);
    inputRange.push(time / CYCLE_MS);
    outputRange.push(MIN_LEVEL + (1 - MIN_LEVEL) * ease(height));
  }
  return progress.interpolate({
    inputRange,
    outputRange,
    extrapolate: 'clamp',
  });
};

const createAnimation = () => {
  const progress = new Animated.Value(0);
  return {
    progress,
    dotLevels: Array.from({ length: DOT_COUNT }, (_, index) =>
      getDotLevel(progress, index),
    ),
  };
};

const Loader = ({ theme, absolutePosition, style, color }) => {
  const [{ progress, dotLevels }] = useState(createAnimation);

  useEffect(() => {
    if (process.env.NODE_ENV === 'test') {
      return undefined;
    }

    // Animated can only run a loop natively when it repeats a single animation;
    // a sequence is restarted from JS on every step.
    const animation = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: CYCLE_MS,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    animation.start();

    return () => animation.stop();
  }, [progress]);

  const indicatorColor =
    color ||
    (theme && theme.colors && (theme.colors.text || theme.colors.onSurface)) ||
    globalStyleVariables.PRIMARY_COLOR;

  return (
    <View
      style={[
        styles.container,
        absolutePosition && styles.absolutePosition,
        style,
      ]}
    >
      <View style={styles.dotsRow}>
        {dotLevels.map((level, index) => (
          <Animated.View
            key={index}
            testID="loader-dot"
            style={[
              styles.dot,
              {
                backgroundColor: indicatorColor,
                opacity: level,
                transform: [{ scale: level }],
              },
            ]}
          />
        ))}
      </View>
    </View>
  );
};

export default withTheme(Loader);
