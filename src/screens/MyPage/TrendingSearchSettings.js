import React from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useLocalization } from '../../components/Localization';
import PXListItem from '../../components/PXListItem';
import {
  GroupedPage,
  ListGroup,
  rowSwitch,
} from '../../components/GroupedList';
import { setSettings } from '../../common/actions/trendingSearchSettings';

const TrendingSearchSettings = () => {
  const { i18n } = useLocalization();
  const dispatch = useDispatch();
  const {
    isShowIllustImage,
    isShowNovelImage,
    isShowRecommendedUser,
    isShowTrendingIllustTag,
    isShowTrendingNovelTag,
    isShowRecommendedUserWork,
  } = useSelector((state) => state.trendingSearchSettings);

  const handleOnSwitchIsShowIllustImage = () => {
    dispatch(
      setSettings({
        isShowIllustImage: !isShowIllustImage,
      }),
    );
  };

  const handleOnSwitchIsShowNovelImage = () => {
    dispatch(
      setSettings({
        isShowNovelImage: !isShowNovelImage,
      }),
    );
  };

  const handleOnSwitchIsShowIllustTag = () => {
    dispatch(
      setSettings({
        isShowTrendingIllustTag: !isShowTrendingIllustTag,
      }),
    );
  };

  const handleOnSwitchIsShowNoveltag = () => {
    dispatch(
      setSettings({
        isShowTrendingNovelTag: !isShowTrendingNovelTag,
      }),
    );
  };

  const handleOnSwitchIsShowRecommendedUser = () => {
    dispatch(
      setSettings({
        isShowRecommendedUser: !isShowRecommendedUser,
      }),
    );
  };

  const handleOnSwitchIsShowRecommendedUserWork = () => {
    dispatch(
      setSettings({
        isShowRecommendedUserWork: !isShowRecommendedUserWork,
      }),
    );
  };

  return (
    <GroupedPage>
      <ListGroup>
        <PXListItem
          title={i18n.trendingSearchSettingsShowTrendingIllustTag}
          description={i18n.trendingSearchSettingsShowTrendingTagDescription}
          right={rowSwitch(
            isShowTrendingIllustTag,
            handleOnSwitchIsShowIllustTag,
          )}
        />
        <PXListItem
          title={i18n.trendingSearchSettingsShowTrendingNovelTag}
          description={i18n.trendingSearchSettingsShowTrendingTagDescription}
          right={rowSwitch(
            isShowTrendingNovelTag,
            handleOnSwitchIsShowNoveltag,
          )}
        />
        <PXListItem
          title={i18n.trendingSearchSettingsShowRecommendedUser}
          description={i18n.trendingSearchSettingsShowTrendingTagDescription}
          right={rowSwitch(
            isShowRecommendedUser,
            handleOnSwitchIsShowRecommendedUser,
          )}
        />
      </ListGroup>
      <ListGroup>
        <PXListItem
          title={i18n.trendingSearchSettingsShowIllustImage}
          right={rowSwitch(isShowIllustImage, handleOnSwitchIsShowIllustImage)}
        />
        <PXListItem
          title={i18n.trendingSearchSettingsShowNovelImage}
          right={rowSwitch(isShowNovelImage, handleOnSwitchIsShowNovelImage)}
        />
        <PXListItem
          title={i18n.trendingSearchSettingsShowRecommendedUserWork}
          right={rowSwitch(
            isShowRecommendedUserWork,
            handleOnSwitchIsShowRecommendedUserWork,
          )}
        />
      </ListGroup>
    </GroupedPage>
  );
};

export default TrendingSearchSettings;
