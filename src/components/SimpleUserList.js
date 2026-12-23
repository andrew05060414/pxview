import React, { forwardRef } from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  Keyboard,
  RefreshControl,
} from 'react-native';
import { useTheme, Text } from 'react-native-paper';
import { useNavigation } from '@react-navigation/native';
import BottomInset from './BottomInset';
import PXTouchable from './PXTouchable';
import PXThumbnail from './PXThumbnail';
import FollowButtonContainer from '../containers/FollowButtonContainer';
import Loader from './Loader';
import LoadFailedView from './LoadFailedView';
import Separator from './Separator';
import { globalStyles } from '../styles';
import { SCREENS } from '../common/constants';
import { useFirstPageCount } from '../common/hooks';

const styles = StyleSheet.create({
  row: {
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  thumnailNameContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  username: {
    marginLeft: 5,
  },
  footer: {
    marginBottom: 20,
  },
  failedFooterLoader: {
    opacity: 0,
  },
  titleContainer: {
    padding: 10,
  },
  title: {
    fontWeight: 'bold',
  },
});

const SimpleUserList = ({
  data: { items, loading, loaded, refreshing, nextUrl, error },
  onRefresh,
  loadMoreItems,
  title,
  innerRef,
}) => {
  const navigation = useNavigation();
  const theme = useTheme();
  const firstPageCount = useFirstPageCount(loaded);

  const handleOnPressUser = (userId) => {
    const { push } = navigation;
    push(SCREENS.UserDetail, { userId });
  };

  const renderItem = ({ item }) => {
    return (
      <PXTouchable onPress={() => handleOnPressUser(item.user.id)}>
        <View style={styles.row}>
          <View style={styles.thumnailNameContainer}>
            <PXThumbnail
              uri={item.user.profile_image_urls.medium}
              // onPress={() => handleOnPressUser(item.user.id)}
            />
            <Text style={styles.username}>{item.user.name}</Text>
          </View>
          <FollowButtonContainer userId={item.user.id} />
        </View>
      </PXTouchable>
    );
  };

  const renderFooter = () => {
    // A failed page keeps the footer's height, see IllustList.
    return (
      <>
        {nextUrl && (loading || error) ? (
          <View style={styles.footer}>
            <Loader style={loading ? null : styles.failedFooterLoader} />
          </View>
        ) : null}
        <BottomInset />
      </>
    );
  };

  const renderEmpty = () =>
    error && !loading ? <LoadFailedView onRetry={onRefresh} /> : null;

  const isInitialLoading = !loaded && loading && !refreshing;
  return (
    <View
      style={[
        globalStyles.container,
        { backgroundColor: theme.colors.background },
      ]}
    >
      {title && (
        <View style={styles.titleContainer}>
          <Text style={styles.title}>{title}</Text>
        </View>
      )}
      {isInitialLoading && <Loader />}
      {!isInitialLoading ? (
        <FlatList
          key={firstPageCount}
          ref={innerRef}
          data={items || []}
          keyExtractor={(item) => item.user.id.toString()}
          renderItem={renderItem}
          ItemSeparatorComponent={Separator}
          keyboardShouldPersistTaps="always"
          onEndReachedThreshold={0.1}
          onEndReached={loadMoreItems}
          ListEmptyComponent={renderEmpty}
          ListFooterComponent={renderFooter}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
          }
          removeClippedSubviews={false} // to prevent flatlist hidden after switch language
          onScroll={Keyboard.dismiss}
        />
      ) : null}
    </View>
  );
};

export default forwardRef((props, ref) => {
  return (
    // eslint-disable-next-line react/jsx-props-no-spreading
    <SimpleUserList {...props} innerRef={ref} />
  );
});
