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
    borderRadius: 25,
  },
  row: {
    flexDirection: 'row',
    padding: 3,
  },
  segment: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
    borderRadius: 22,
  },
  selected: {
    backgroundColor: 'rgba(127, 127, 127, .2)',
  },
  text: {
    fontSize: 14,
  },
  selectedText: {
    fontWeight: '600',
  },
});

// Switches between the parts of a page, like the pills of the tab bars.
const SegmentBar = ({ items, selected, onSelect }) => {
  const theme = useTheme();
  const { text } = theme.colors;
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
                  style={[
                    styles.text,
                    isSelected && styles.selectedText,
                    { color: text },
                  ]}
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
