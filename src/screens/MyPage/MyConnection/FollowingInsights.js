import React, { useState, useMemo } from 'react';
import { StyleSheet, View, FlatList, Text } from 'react-native';
import { useSelector, useDispatch } from 'react-redux';
import {
  useTheme,
  Button,
  ProgressBar,
  Subheading,
  Caption,
  Divider,
} from 'react-native-paper';
import { useLocalization } from '../../../components/Localization';
import BottomInset from '../../../components/BottomInset';
import { Card, GlassBackground } from '../../../components/GroupedList';
import SegmentBar from '../../../components/SegmentBar';
import { TopInsetView } from '../../../components/FloatingTop';
import PXListItem from '../../../components/PXListItem';
import EmptyStateView from '../../../components/EmptyStateView';
import {
  syncFollowingInsightsStart,
  syncFollowingInsightsCancel,
} from '../../../common/actions/followingInsights';
import {
  sortAuthorsByActivity,
  bucketByInactivity,
} from '../../../common/helpers/followingInsightsCompute';
import { SCREENS } from '../../../common/constants';
import { globalStyleVariables } from '../../../styles';

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerCard: {
    padding: 16,
    paddingBottom: 8,
  },
  syncRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  progressContainer: {
    marginVertical: 6,
  },
  authorSub: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  restrictBadge: {
    fontSize: 11,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 3,
    marginRight: 6,
    overflow: 'hidden',
  },
});

const FollowingInsights = ({ navigation }) => {
  const dispatch = useDispatch();
  const theme = useTheme();
  const { i18n } = useLocalization();
  const [activeTab, setActiveTab] = useState('all');

  const { syncing, progress, lastSyncedAt, error, authors } = useSelector(
    (state) => state.followingInsights,
  );

  const authorList = useMemo(() => Object.values(authors || {}), [authors]);
  const sortedAll = useMemo(() => sortAuthorsByActivity(authorList), [
    authorList,
  ]);
  const buckets = useMemo(() => bucketByInactivity(authorList), [authorList]);

  const displayedAuthors = useMemo(() => {
    switch (activeTab) {
      case 'active':
        return buckets.active;
      case 'stale3m':
        return buckets.stale3m;
      case 'stale1y':
        return buckets.stale1y;
      case 'unknown':
        return buckets.unknown;
      default:
        return sortedAll;
    }
  }, [activeTab, buckets, sortedAll]);

  const handleOnPressSync = () => {
    if (syncing) {
      dispatch(syncFollowingInsightsCancel());
    } else {
      dispatch(syncFollowingInsightsStart());
    }
  };

  const handleOnPressAuthor = (authorId) => {
    if (authorId) {
      navigation.navigate(SCREENS.UserDetail, { userId: authorId });
    }
  };

  const renderAuthorItem = ({ item }) => {
    const isPrivate = item.restrict === 'private';
    const dateStr = item.lastActiveAt
      ? item.lastActiveAt.slice(0, 10)
      : i18n.followingInsightsNoActivity;

    return (
      <PXListItem
        key={item.id}
        title={item.name || `User ${item.id}`}
        description={`${i18n.followingInsightsLastActive}: ${dateStr} · ${
          i18n.userIllusts
        }: ${item.illustCount || 0} · ${i18n.userNovels}: ${
          item.novelCount || 0
        }`}
        left={() => (
          <View style={{ justifyContent: 'center', marginRight: 6 }}>
            <Text
              style={[
                styles.restrictBadge,
                {
                  backgroundColor: isPrivate ? '#ff9800' : '#2196f3',
                  color: '#fff',
                },
              ]}
            >
              {isPrivate ? i18n.followingPrivate : i18n.followingPublic}
            </Text>
          </View>
        )}
        onPress={() => handleOnPressAuthor(item.id)}
      />
    );
  };

  return (
    <TopInsetView
      style={[styles.container, { backgroundColor: theme.colors.background }]}
    >
      <GlassBackground />
      <Card>
        <View style={styles.headerCard}>
          <View style={styles.syncRow}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Subheading>
                {i18n.followingInsightsTitle} ({authorList.length})
              </Subheading>
              {lastSyncedAt ? (
                <Caption>
                  {i18n.followingInsightsLastSynced}:{' '}
                  {new Date(lastSyncedAt).toLocaleString()}
                </Caption>
              ) : null}
              {error ? (
                <Caption style={{ color: theme.colors.error }}>
                  {String(error)}
                </Caption>
              ) : null}
            </View>
            <Button
              mode={syncing ? 'outlined' : 'contained'}
              buttonColor={syncing ? undefined : globalStyleVariables.PRIMARY_COLOR}
              textColor={syncing ? globalStyleVariables.PRIMARY_COLOR : '#fff'}
              loading={syncing}
              onPress={handleOnPressSync}
            >
              {syncing
                ? i18n.followingInsightsCancel
                : i18n.followingInsightsSync}
            </Button>
          </View>

          {syncing && (
            <View style={styles.progressContainer}>
              <ProgressBar
                indeterminate={progress.pagesDone === 0}
                progress={0.5}
                color={globalStyleVariables.PRIMARY_COLOR}
              />
              <Caption>
                {i18n.followingInsightsSyncing} ({progress.authorsSynced}{' '}
                {i18n.user})
              </Caption>
            </View>
          )}
        </View>
      </Card>
      <SegmentBar
        items={[
          {
            key: 'all',
            title: `${i18n.followingInsightsTabAll} (${sortedAll.length})`,
          },
          {
            key: 'active',
            title: `${i18n.followingInsightsTabActive} (${buckets.active.length})`,
          },
          {
            key: 'stale3m',
            title: `${i18n.followingInsightsTabStale3m} (${buckets.stale3m.length})`,
          },
          {
            key: 'stale1y',
            title: `${i18n.followingInsightsTabStale1y} (${buckets.stale1y.length})`,
          },
          {
            key: 'unknown',
            title: `${i18n.followingInsightsTabUnknown} (${buckets.unknown.length})`,
          },
        ]}
        selected={activeTab}
        onSelect={setActiveTab}
      />

      {displayedAuthors.length === 0 ? (
        <EmptyStateView
          iconName="users"
          iconType="font-awesome"
          title={
            authorList.length === 0
              ? i18n.followingInsightsEmpty
              : i18n.noSearchResult
          }
        />
      ) : (
        <FlatList
          data={displayedAuthors}
          keyExtractor={(item) => item.id}
          renderItem={renderAuthorItem}
          ItemSeparatorComponent={Divider}
          ListFooterComponent={BottomInset}
        />
      )}
    </TopInsetView>
  );
};

export default FollowingInsights;
