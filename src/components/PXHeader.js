import React from 'react';
import { StyleSheet, View, Platform, SafeAreaView } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { HeaderBackButton } from '@react-navigation/elements';
import { useTheme } from 'react-native-paper';
import Ionicons from 'react-native-vector-icons/Ionicons';
import DrawerMenuButton from './DrawerMenuButton';
import GlassView from './GlassView';
import { TopFade } from './FloatingTop';
import HAS_LIQUID_GLASS from '../common/helpers/liquidGlass';
import { HeaderTintContext } from '../common/hooks/useHeaderTint';
import { globalStyleVariables } from '../styles';

const styles = StyleSheet.create({
  containerShadow: {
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
        elevation: 1,
      },
    }),
  },
  containerDark: {
    backgroundColor: globalStyleVariables.PRIMARY_COLOR,
  },
  absolutePosition: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    // no height: on iOS SafeAreaView adds the status bar on top of the row
    zIndex: 100,
    backgroundColor: 'rgba(0, 0, 0, .5)',
  },
  subContainer: {
    // ...Platform.select({
    //   ios: {
    //     paddingTop:
    //       parseInt(Platform.Version, 10) < 11
    //         ? globalStyleVariables.STATUSBAR_HEIGHT
    //         : 0,
    //   },
    //   android: {
    //     paddingTop: globalStyleVariables.STATUSBAR_HEIGHT,
    //     height:
    //       globalStyleVariables.STATUSBAR_HEIGHT +
    //       globalStyleVariables.APPBAR_HEIGHT,
    //   },
    // }),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: globalStyleVariables.APPBAR_HEIGHT,
  },
  glassOverImage: {
    backgroundColor: 'transparent',
  },
  glassContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingBottom: 8,
    minHeight: 52,
    gap: 8,
  },
  glassButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  glassButtonContent: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    paddingHorizontal: 0,
    marginHorizontal: 0,
  },
  glassActions: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

const PXHeader = ({
  showMenuButton,
  showBackButton,
  headerTitle,
  headerRight,
  darkTheme,
  absolutePosition,
  withShadow = true,
  onPressBackButton,
}) => {
  const theme = useTheme();
  const navigation = useNavigation();

  const handleOnPressDrawerMenuButton = () => {
    navigation.openDrawer();
  };

  const handleOnPressBackButton = () => {
    if (onPressBackButton) {
      onPressBackButton();
    } else {
      navigation.goBack();
    }
  };

  // Only the header of the image viewer lies on a black page.
  const isDark = absolutePosition || theme.dark;
  const tint = absolutePosition ? '#fff' : theme.colors.headerTint;

  if (HAS_LIQUID_GLASS) {
    return (
      <HeaderTintContext.Provider value={tint}>
        <SafeAreaView
          style={
            absolutePosition && [styles.absolutePosition, styles.glassOverImage]
          }
        >
          {absolutePosition && <TopFade color="#000000" />}
          <View style={styles.glassContainer}>
            {showBackButton && (
              <GlassView dark={isDark} style={styles.glassButton}>
                <HeaderBackButton
                  displayMode="minimal"
                  onPress={handleOnPressBackButton}
                  tintColor={tint}
                  style={styles.glassButtonContent}
                  backImage={({ tintColor }) => (
                    <Ionicons name="chevron-back" size={26} color={tintColor} />
                  )}
                />
              </GlassView>
            )}
            {headerTitle}
            {headerRight && (
              <GlassView dark={isDark} style={styles.glassActions}>
                {headerRight}
              </GlassView>
            )}
          </View>
        </SafeAreaView>
      </HeaderTintContext.Provider>
    );
  }

  return (
    <SafeAreaView
      style={[
        { backgroundColor: theme.colors.headerBackground },
        // darkTheme && styles.containerDark,
        absolutePosition && styles.absolutePosition,
        withShadow && styles.containerShadow,
      ]}
    >
      <View style={styles.subContainer}>
        {showMenuButton && (
          <DrawerMenuButton
            onPress={handleOnPressDrawerMenuButton}
            color={darkTheme ? '#fff' : globalStyleVariables.PRIMARY_COLOR}
          />
        )}
        {showBackButton && (
          <HeaderBackButton
            onPress={handleOnPressBackButton}
            tintColor={darkTheme && '#fff'}
          />
        )}
        {headerTitle}
        {headerRight}
      </View>
    </SafeAreaView>
  );
};

export default PXHeader;
