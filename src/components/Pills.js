import React from 'react';
import { View, StyleSheet, Platform, TouchableOpacity, Text } from 'react-native';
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
  glass: {
    marginHorizontal: 12,
    marginBottom: 8,
    padding: 4,
    borderRadius: 24,
    borderBottomWidth: 0,
    backgroundColor: 'transparent',
  },
});

const Pills = (props) => {
  const {
    items,
    selectedIndex,
    style,
    onPressItem,
    renderRightButton,
    theme,
  } = props;
  const Container = HAS_LIQUID_GLASS ? GlassView : View;
  const selectedColor = HAS_LIQUID_GLASS
    ? theme.colors.primary
    : theme.colors.headerBackground;
  const unselectedTextColor = HAS_LIQUID_GLASS ? theme.colors.text : 'gray';
  return (
    <Container
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.background,
        },
        style,
        HAS_LIQUID_GLASS && styles.glass,
      ]}
    >
      <View style={styles.subContainer}>
        {items.map((item, index) => {
          const isSelected = index === selectedIndex;
          return (
            <TouchableOpacity
              key={item.title}
              onPress={() => onPressItem(index)}
              style={[
                styles.pillButton,
                isSelected && styles.pillButtonSelected,
                {
                  backgroundColor: isSelected ? selectedColor : 'transparent',
                },
              ]}
            >
              <Text
                style={[
                  styles.pillText,
                  {
                    color: isSelected ? '#fff' : unselectedTextColor,
                  },
                ]}
              >
                {item.title}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {renderRightButton && renderRightButton()}
    </Container>
  );
};

export default withTheme(Pills);
