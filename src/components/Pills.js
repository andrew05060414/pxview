import React from 'react';
import {
  View,
  StyleSheet,
  Platform,
  TouchableOpacity,
  Text,
} from 'react-native';
import { withTheme } from 'react-native-paper';
import GlassView from './GlassView';
import HAS_LIQUID_GLASS from '../common/helpers/liquidGlass';

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    ...Platform.select({
      ios: {
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(0, 0, 0, .3)',
      },
      android: {
        shadowColor: 'black',
        shadowOpacity: 0.1,
        shadowRadius: StyleSheet.hairlineWidth,
        shadowOffset: {
          height: StyleSheet.hairlineWidth,
        },
        elevation: 4,
      },
    }),
  },
  subContainer: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
  },
  pillButton: {
    padding: 10,
    paddingHorizontal: 10,
    marginHorizontal: 15,
  },
  pillButtonSelected: {
    borderRadius: 20,
  },
  pillText: {
    fontSize: 14,
  },
  glassRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 40,
    marginBottom: 8,
  },
  glassPill: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 20,
  },
  glassButton: {
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 17,
  },
  glassRightButton: {
    position: 'absolute',
    right: 12,
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

const Pills = (props) => {
  const { items, selectedIndex, style, onPressItem, renderRightButton, theme } =
    props;
  // selected the same way as in the glass tab bar of PXTabView
  const selectedColor = HAS_LIQUID_GLASS
    ? 'rgba(127, 127, 127, .2)'
    : theme.colors.headerBackground;
  const selectedTextColor = HAS_LIQUID_GLASS ? theme.colors.text : '#fff';
  const unselectedTextColor = HAS_LIQUID_GLASS ? theme.colors.text : 'gray';
  const buttons = items.map((item, index) => {
    const isSelected = index === selectedIndex;
    return (
      <TouchableOpacity
        key={item.title}
        onPress={() => onPressItem(index)}
        accessibilityRole="tab"
        accessibilityState={{ selected: isSelected }}
        style={[
          HAS_LIQUID_GLASS ? styles.glassButton : styles.pillButton,
          isSelected && !HAS_LIQUID_GLASS && styles.pillButtonSelected,
          { backgroundColor: isSelected ? selectedColor : 'transparent' },
        ]}
      >
        <Text
          style={[
            styles.pillText,
            HAS_LIQUID_GLASS && isSelected && { fontWeight: '600' },
            { color: isSelected ? selectedTextColor : unselectedTextColor },
          ]}
        >
          {item.title}
        </Text>
      </TouchableOpacity>
    );
  });
  if (HAS_LIQUID_GLASS) {
    return (
      <View style={styles.glassRow} pointerEvents="box-none">
        <GlassView style={styles.glassPill}>{buttons}</GlassView>
        {renderRightButton && (
          <GlassView style={styles.glassRightButton}>
            {renderRightButton()}
          </GlassView>
        )}
      </View>
    );
  }
  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.colors.background },
        style,
      ]}
    >
      <View style={styles.subContainer}>{buttons}</View>
      {renderRightButton && renderRightButton()}
    </View>
  );
};

export default withTheme(Pills);
