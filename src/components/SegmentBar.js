import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useTheme } from 'react-native-paper';
import Surface from './Surface';

const styles = StyleSheet.create({
  scroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
  content: {
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  bar: {
    borderRadius: 20,
  },
  row: {
    flexDirection: 'row',
    padding: 3,
  },
  segment: {
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 17,
  },
  selected: {
    backgroundColor: 'rgba(127, 127, 127, .2)',
  },
  text: {
    fontSize: 14,
  },
});

// Switches between the parts of a page, like the pills of the tab bars.
const SegmentBar = ({ items, selected, onSelect }) => {
  const theme = useTheme();
  const { primary, text } = theme.colors;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroll}
      contentContainerStyle={styles.content}
    >
      <Surface style={styles.bar}>
        <View style={styles.row}>
          {items.map(({ key, title }) => {
            const isSelected = key === selected;
            return (
              <TouchableOpacity
                key={key}
                accessibilityRole="tab"
                accessibilityState={{ selected: isSelected }}
                onPress={() => onSelect(key)}
                style={[styles.segment, isSelected && styles.selected]}
              >
                <Text
                  style={[styles.text, { color: isSelected ? primary : text }]}
                >
                  {title}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </Surface>
    </ScrollView>
  );
};

export default SegmentBar;
