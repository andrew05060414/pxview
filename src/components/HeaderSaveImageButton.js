import React, { PureComponent } from 'react';
import { StyleSheet } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import enhanceSaveImage from './HOC/enhanceSaveImage';
import PXTouchable from './PXTouchable';
import useHeaderTint from '../common/hooks/useHeaderTint';

const styles = StyleSheet.create({
  icon: {
    padding: 10,
  },
});

class HeaderSaveImageButton extends PureComponent {
  handleOnPressSaveImage = () => {
    const {
      saveImage,
      imageUrls,
      imageIndex,
      workId,
      workTitle,
      workType,
      userId,
      userName,
    } = this.props;
    saveImage({
      imageUrls,
      imageIndex,
      workId,
      workTitle,
      workType,
      userId,
      userName,
    });
  };

  render() {
    const { saveAll, saveImage, tint, ...restProps } = this.props;
    return (
      <PXTouchable onPress={this.handleOnPressSaveImage} {...restProps}>
        <Icon
          name={saveAll ? 'content-save-all' : 'content-save'}
          size={20}
          style={styles.icon}
          color={tint}
        />
      </PXTouchable>
    );
  }
}

const EnhancedButton = enhanceSaveImage(HeaderSaveImageButton);

export default (props) => (
  // eslint-disable-next-line react/jsx-props-no-spreading
  <EnhancedButton {...props} tint={useHeaderTint()} />
);
