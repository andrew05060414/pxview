import React, { Fragment, forwardRef } from 'react';
import { StyleSheet, View, RefreshControl, ScrollView } from 'react-native';
import { useDispatch } from 'react-redux';
import { useTheme, Text, Caption } from 'react-native-paper';
import { useNavigation } from '@react-navigation/native';
import Loader from './Loader';
import LoadFailedView from './LoadFailedView';
import PXTouchable from './PXTouchable';
import Separator from './Separator';
import { SCREENS } from '../common/constants';
import { addSearchHistory } from '../common/actions/searchHistory';
import { globalStyles } from '../styles';
import BottomInset from './BottomInset';
import { TopInsetList } from './FloatingTop';

const styles = StyleSheet.create({
  row: {
    padding: 10,
    flexDirection: 'column',
  },
});
const SimpleTagList = forwardRef(
  (
    {
      data: { items, loading, loaded, refreshing, error },
      onRefresh,

      searchType,
    },
    ref,
  ) => {
    const dispatch = useDispatch();
    const theme = useTheme();
    const navigation = useNavigation();

    const handleOnPressItem = (item) => {
      dispatch(addSearchHistory(item.tag));
      navigation.push(SCREENS.SearchResult, {
        word: item.tag,
        searchType,
      });
    };
    const isInitialLoading = !loaded && loading && !refreshing;
    const isFailed = error && !loading && !items?.length;
    return (
      <View
        style={[
          globalStyles.container,
          { backgroundColor: theme.colors.background },
        ]}
      >
        {isInitialLoading && <Loader />}
        {!isInitialLoading ? (
          <TopInsetList>
            <ScrollView
              ref={ref}
              refreshControl={
                <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
              }
            >
              {isFailed && <LoadFailedView onRetry={onRefresh} />}
              {(items || []).map((item, index) => {
                return (
                  <Fragment key={item.tag}>
                    <PXTouchable
                      key={item.tag}
                      onPress={() => handleOnPressItem(item)}
                    >
                      <View style={styles.row}>
                        <Text>#{item.tag}</Text>
                        {item.translated_name && (
                          <Caption>{item.translated_name}</Caption>
                        )}
                      </View>
                    </PXTouchable>
                    {index < items.length - 1 && <Separator />}
                  </Fragment>
                );
              })}
              <BottomInset />
            </ScrollView>
          </TopInsetList>
        ) : null}
      </View>
    );
  },
);

export default SimpleTagList;
