import React from 'react';
import { Button } from 'react-native-paper';
import EmptyStateView from './EmptyStateView';
import { useLocalization } from './Localization';

const LoadFailedView = ({ onRetry }) => {
  const { i18n } = useLocalization();
  return (
    <EmptyStateView
      iconName="error-outline"
      actionButton={
        <Button mode="contained" onPress={onRetry}>
          {i18n.retry}
        </Button>
      }
    />
  );
};

export default LoadFailedView;
