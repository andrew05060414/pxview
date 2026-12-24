import React, { Children, cloneElement, Fragment } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Divider, Switch, useTheme } from 'react-native-paper';
import Ionicons from 'react-native-vector-icons/Ionicons';
import BottomInset from './BottomInset';
import GlassView from './GlassView';
import { TopInsetList } from './FloatingTop';
import HAS_LIQUID_GLASS from '../common/helpers/liquidGlass';

const CARD_RADIUS = 22;

const styles = StyleSheet.create({
  page: {
    flex: 1,
  },
  content: {
    paddingBottom: 16,
  },
  card: {
    marginTop: 16,
    marginHorizontal: 16,
    borderRadius: CARD_RADIUS,
    overflow: 'hidden',
  },
  // Without glass the card is a plain surface that lifts off the page.
  solidCard: {
    elevation: 1,
  },
  divider: {
    marginLeft: 16,
  },
  icon: {
    alignSelf: 'center',
    marginLeft: 8,
  },
  switch: {
    alignSelf: 'center',
  },
  chevron: {
    alignSelf: 'center',
  },
  groupedRow: {
    marginHorizontal: 16,
    overflow: 'hidden',
  },
  groupedRowFirst: {
    marginTop: 16,
    borderTopLeftRadius: CARD_RADIUS,
    borderTopRightRadius: CARD_RADIUS,
  },
  groupedRowLast: {
    borderBottomLeftRadius: CARD_RADIUS,
    borderBottomRightRadius: CARD_RADIUS,
  },
});

// For the "left" of a PXListItem.
export const rowIcon =
  (name) =>
  ({ color, style }) =>
    (
      <Ionicons
        name={name}
        size={22}
        color={color}
        style={[style, styles.icon]}
      />
    );

// For the "right" of a PXListItem that opens another page.
const RowChevron = ({ color, style }) => {
  const theme = useTheme();
  return (
    <Ionicons
      name="chevron-forward"
      size={18}
      color={color}
      style={[style, styles.chevron, { opacity: theme.dark ? 0.55 : 0.35 }]}
    />
  );
};

export const rowChevron = ({ color, style }) => (
  <RowChevron color={color} style={style} />
);

// For the "right" of a PXListItem that turns something on and off.
export const rowSwitch = (value, onValueChange) => () =>
  <Switch style={styles.switch} value={value} onValueChange={onValueChange} />;

export const getCardBackgroundColor = (theme) => {
  // the dark theme of paper has the same color for page and surface
  if (HAS_LIQUID_GLASS) {
    return theme.dark ? 'rgba(31, 31, 31, 0.78)' : 'rgba(255, 255, 255, 0.82)';
  }
  return theme.dark ? '#1f1f1f' : '#ffffff';
};

// Keeps long FlatLists virtualized while giving rows the rounded card look.
export const getGroupedRowStyle = (index, count, theme) => [
  styles.groupedRow,
  !HAS_LIQUID_GLASS && styles.solidCard,
  { backgroundColor: getCardBackgroundColor(theme) },
  index === 0 && styles.groupedRowFirst,
  index === count - 1 && styles.groupedRowLast,
];

export const groupedDividerStyle = styles.divider;

export const Card = ({ children }) => {
  const theme = useTheme();
  if (HAS_LIQUID_GLASS) {
    return <GlassView style={styles.card}>{children}</GlassView>;
  }
  return (
    <View
      style={[
        styles.card,
        styles.solidCard,
        // the dark theme of paper has the same color for page and surface
        { backgroundColor: theme.dark ? '#1f1f1f' : '#ffffff' },
      ]}
    >
      {children}
    </View>
  );
};

export const GlassBackground = () => {
  const theme = useTheme();
  const { primary } = theme.colors;
  // glass only shows where there is some color behind it
  if (!HAS_LIQUID_GLASS || !primary) {
    return null;
  }
  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        {
          experimental_backgroundImage: `linear-gradient(to bottom, ${primary}00 8%, ${primary}2e 32%, ${primary}00 100%)`,
        },
      ]}
    />
  );
};

// Rows that belong together, on one rounded card. It takes PXListItem rows and
// puts the lines between them itself.
export const ListGroup = ({ children }) => (
  <Card>
    {/* toArray drops the rows switched off with "condition && <row />" */}
    {Children.toArray(children).map((row, index) => (
      <Fragment key={row.key}>
        {index > 0 && <Divider style={styles.divider} />}
        {cloneElement(row, { withDivider: false })}
      </Fragment>
    ))}
  </Card>
);

// A scrolling page of ListGroups.
export const GroupedPage = ({ children, ...restProps }) => {
  const theme = useTheme();
  const { background } = theme.colors;
  return (
    <View style={[styles.page, { backgroundColor: background }]}>
      <GlassBackground />
      <TopInsetList>
        {/* eslint-disable-next-line react/jsx-props-no-spreading */}
        <ScrollView contentContainerStyle={styles.content} {...restProps}>
          {children}
          <BottomInset />
        </ScrollView>
      </TopInsetList>
    </View>
  );
};
