import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from 'react-native-paper';
import Icon from 'react-native-vector-icons/Ionicons';
import PXThumbnailTouchable from './PXThumbnailTouchable';
import PXTouchable from './PXTouchable';
import PremiumBadge from './PremiumBadge';
import { Card } from './GroupedList';
import { THEME_TYPES } from '../common/constants';

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
  },
  usernameContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 12,
  },
  nameTouchable: {
    flexShrink: 1,
  },
  username: {
    fontSize: 18,
    fontWeight: '600',
  },
  premiumBadge: {
    marginLeft: 8,
  },
  themeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(127, 127, 127, .14)',
  },
});

const UserCover = ({
  user,
  avatarSize,
  onPressAvatar,
  onPressChangeTheme,
  themeName,
}) => {
  const theme = useTheme();
  const { text } = theme.colors;
  return (
    <Card>
      <View style={styles.row}>
        <PXThumbnailTouchable
          key={user.profile_image_urls.px_170x170}
          uri={user.profile_image_urls.px_170x170}
          size={avatarSize || 64}
          onPress={onPressAvatar}
        />
        <View style={styles.usernameContainer}>
          <PXTouchable
            style={styles.nameTouchable}
            onPress={onPressAvatar}
            hitSlop={{ top: 20, left: 20, bottom: 20, right: 20 }}
          >
            <Text numberOfLines={1} style={[styles.username, { color: text }]}>
              {user.name}
            </Text>
          </PXTouchable>
          {user.is_premium && (
            <PremiumBadge containerStyle={styles.premiumBadge} />
          )}
        </View>
        <PXTouchable style={styles.themeButton} onPress={onPressChangeTheme}>
          <Icon
            name={themeName === THEME_TYPES.DARK ? 'sunny' : 'moon'}
            size={22}
            color={text}
          />
        </PXTouchable>
      </View>
    </Card>
  );
};

export default UserCover;
