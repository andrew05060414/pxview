import React, { forwardRef } from 'react';
import {
  View,
  StyleSheet,
  Keyboard,
  RefreshControl,
} from 'react-native';
import { useTheme, Text } from 'react-native-paper';
import { useNavigation } from '@react-navigation/native';
import PXTouchable from './PXTouchable';
import PXThumbnail from './PXThumbnail';
import FollowButtonContainer from '../containers/FollowButtonContainer';
import Loader from './Loader';
import LoadFailedView from './LoadFailedView';
import PagedFlatList from './PagedFlatList';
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
  titleContainer: {
    padding: 10,
  },
  title: {
    fontWeight: 'bold',
  },
});

const SimpleUserList = ({
  data,
  onRefresh,
  loadMoreItems,
  title,
  innerRef,
}) => {
  const { items, loading, loaded, refreshing, error } = data;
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
        <PagedFlatList
          key={firstPageCount}
          innerRef={innerRef}
          page={data}
          data={items || []}
          keyExtractor={(item) => item.user.id.toString()}
          renderItem={renderItem}
          ItemSeparatorComponent={Separator}
          keyboardShouldPersistTaps="always"
          onEndReachedThreshold={0.1}
          loadMoreItems={loadMoreItems}
          ListEmptyComponent={renderEmpty}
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
