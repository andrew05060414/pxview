import React, { useState } from 'react';
import { View, Alert, StyleSheet } from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { Button, Divider, TextInput } from 'react-native-paper';
import { Card, GroupedPage } from '../../components/GroupedList';
import { connectLocalization } from '../../components/Localization';
import { setAiSettings } from '../../common/actions/aiSettings';
import { isBackendUrlAllowed } from '../../common/helpers/backendUrl';
import { sendChatRequest } from '../../common/helpers/llmClient';
import { globalStyleVariables } from '../../styles';

const styles = StyleSheet.create({
  input: {
    backgroundColor: 'transparent',
  },
  divider: {
    marginLeft: 16,
  },
  buttons: {
    marginTop: 6,
    paddingHorizontal: 16,
  },
  button: {
    marginTop: 10,
    borderRadius: 24,
  },
  buttonContent: {
    height: 44,
  },
});

const AISettings = ({ i18n }) => {
  const aiSettings = useSelector((state) => state.aiSettings);
  const dispatch = useDispatch();
  const [baseUrl, setBaseUrl] = useState(aiSettings.baseUrl);
  const [model, setModel] = useState(aiSettings.model);
  const [apiKey, setApiKey] = useState(aiSettings.apiKey);
  const [maxBatchSize, setMaxBatchSize] = useState(
    String(aiSettings.maxBatchSize),
  );
  const [isTesting, setTesting] = useState(false);

  const handleOnPressSave = () => {
    const url = baseUrl.trim();
    if (url && !isBackendUrlAllowed(url)) {
      Alert.alert(i18n.aiSettingsTitle, i18n.backendUrlNotAllowed);
      return;
    }
    dispatch(
      setAiSettings({
        baseUrl: url,
        model: model.trim(),
        apiKey: apiKey.trim(),
        maxBatchSize: Math.max(1, parseInt(maxBatchSize, 10) || 40),
      }),
    );
  };

  const handleOnPressTestConnection = async () => {
    setTesting(true);
    try {
      await sendChatRequest(
        {
          baseUrl: baseUrl.trim(),
          model: model.trim(),
          apiKey: apiKey.trim(),
        },
        [{ role: 'user', content: 'ping' }],
        { max_tokens: 8 },
      );
      Alert.alert(i18n.aiSettingsTitle, i18n.aiSettingsTestSuccess);
    } catch (err) {
      Alert.alert(
        i18n.aiSettingsTitle,
        `${i18n.aiSettingsTestFailure}\n${err.message}`,
      );
    } finally {
      setTesting(false);
    }
  };

  return (
    <GroupedPage
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
    >
      <Card>
        <TextInput
          label={i18n.aiSettingsBaseUrl}
          value={baseUrl}
          autoCapitalize="none"
          autoCorrect={false}
          underlineColor="transparent"
          style={styles.input}
          onChangeText={setBaseUrl}
        />
        <Divider style={styles.divider} />
        <TextInput
          label={i18n.aiSettingsModel}
          value={model}
          autoCapitalize="none"
          autoCorrect={false}
          underlineColor="transparent"
          style={styles.input}
          onChangeText={setModel}
        />
        <Divider style={styles.divider} />
        <TextInput
          label={i18n.aiSettingsApiKey}
          value={apiKey}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          underlineColor="transparent"
          style={styles.input}
          onChangeText={setApiKey}
        />
        <Divider style={styles.divider} />
        <TextInput
          label={i18n.aiSettingsMaxBatchSize}
          value={maxBatchSize}
          keyboardType="numeric"
          underlineColor="transparent"
          style={styles.input}
          onChangeText={setMaxBatchSize}
        />
      </Card>
      <View style={styles.buttons}>
        <Button
          mode="contained"
          buttonColor={globalStyleVariables.PRIMARY_COLOR}
          style={styles.button}
          contentStyle={styles.buttonContent}
          onPress={handleOnPressTestConnection}
          loading={isTesting}
          disabled={isTesting}
        >
          {i18n.aiSettingsTestConnection}
        </Button>
        <Button
          mode="outlined"
          textColor={globalStyleVariables.PRIMARY_COLOR}
          style={styles.button}
          contentStyle={styles.buttonContent}
          onPress={handleOnPressSave}
        >
          {i18n.save}
        </Button>
      </View>
    </GroupedPage>
  );
};

export default connectLocalization(AISettings);
