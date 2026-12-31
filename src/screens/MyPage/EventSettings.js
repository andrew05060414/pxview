import React, { useState, useSyncExternalStore } from 'react';
import {
  Alert,
  Switch,
  Text,
  TextInput,
  View,
  StyleSheet,
} from 'react-native';
import { Button, useTheme } from 'react-native-paper';
import { useLocalization } from '../../components/Localization';
import { isEndpointAllowed, mayDeliver, reporter } from '../../common/helpers/pxviewEvents';

const styles = StyleSheet.create({
  section: { padding: 16, gap: 12 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  input: {
    paddingHorizontal: 14,
    borderRadius: 14,
    minHeight: 46,
    backgroundColor: 'rgba(127, 127, 127, .14)',
  },
  button: { borderRadius: 22 },
  title: { fontSize: 16, fontWeight: '600' },
});

export default function EventSettings() {
  const { colors } = useTheme();
  const { i18n } = useLocalization();
  const saved = useSyncExternalStore(reporter.subscribe, reporter.snapshot);
  const activityCount = useSyncExternalStore(
    reporter.subscribe,
    reporter.activityCount,
  );
  const [url, setUrl] = useState();
  const [secret, setSecret] = useState();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const held = !!saved.endpoint && !isEndpointAllowed(saved.endpoint);
  const needsHttp = !!saved.endpoint && !held && !mayDeliver(saved);
  const isStuck =
    saved.enabled &&
    !held && !needsHttp &&
    !saved.redirected &&
    saved.queue.some((row) => row.attempts > 0);
  const text = { color: colors.onSurface || colors.text };
  const input = [styles.input, text];
  const placeholderColor = colors.placeholder || colors.onSurfaceVariant;
  const save = async (enabled, { toggle = false, decision } = {}) => {
    setBusy(true);
    try {
      const disable = toggle && !enabled;
      await reporter.configure(
        enabled,
        disable ? saved.endpoint : url ?? saved.endpoint,
        disable ? undefined : secret,
        decision,
      );
      if (!disable) {
        setSecret(undefined);
        setUrl(undefined);
      }
      setMessage('已保存');
    } catch (error) {
      if (error.preview) {
        const preview = error.preview;
        const details = [
          preview.from.endpoint || '∅',
          '→ ' + (preview.to || '∅'),
          i18n.eventQueueTitle +
            ': ' +
            (preview.from.queue.length + reporter.activityCount()),
        ].join('\n');
        const cancel = { text: i18n.cancel, style: 'cancel' };
        const confirm = (label, change, style = 'default') => ({
          text: label,
          style,
          onPress: () => save(enabled, {
            toggle,
            decision: { preview, ...change },
          }),
        });
        setMessage('');
        if (error.message === 'queue') {
          Alert.alert(i18n.eventQueueTitle, i18n.eventQueueInfo + '\n' + details, [
            cancel,
            confirm(i18n.eventQueueDiscard, { choice: 'discard' }, 'destructive'),
            ...(preview.to ? [confirm(i18n.eventQueueSend, { choice: 'send' })] : []),
          ]);
        } else {
          // Explicit and separate from the send/discard decision. Cancelling
          // either dialog does not change saved settings or the queue.
          Alert.alert(i18n.eventHttpTitle, i18n.eventHttpInfo + '\n' + details, [
            cancel, confirm(i18n.eventHttpAllow, { allowHttp: true }),
          ]);
        }
        return;
      }
      setMessage(
        {
          staleDecision: i18n.eventDecisionStale,
          URL: i18n.backendUrlNotAllowed,
          Token: i18n.eventTokenNeeded,
          TokenText: i18n.eventTokenInvalid,
        }[error.message] || '保存失败，请检查地址和系统凭据设置。',
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.section}>
      <View style={styles.row}>
        <Text style={[styles.title, text]}>自动上报到 PXRead</Text>
        <Switch
          accessibilityLabel="自动上报到 PXRead"
          value={saved.enabled}
          disabled={busy}
          onValueChange={(value) => save(value, { toggle: true })}
        />
      </View>
      <Text style={text}>
        发送新收藏（含私密收藏）和新关注，只发到下面填的地址。建议用 HTTPS，HTTP
        会明文传输事件和令牌，只能用于本地网络中的地址。
      </Text>
      <View style={styles.row}>
        <Text style={[styles.title, text]}>同时上报浏览和阅读</Text>
        <Switch
          accessibilityLabel="同时上报浏览和阅读"
          value={!!saved.activityOn}
          disabled={busy || !(saved.enabled || saved.activityOn)}
          onValueChange={(on) =>
            reporter
              .setActivity(on)
              .catch(() => setMessage('保存失败，请重试。'))
          }
        />
      </View>
      <Text style={text}>
        默认关闭。打开后还会发送看过的作品和作者、停留时长、阅读进度、搜索词和筛选、取消收藏和关注、屏蔽，并注明是从推荐、搜索、排行榜还是关注里点进来的。关闭后不再记录，还没发出的也会删掉。
      </Text>
      {activityCount > 0 && (
        <Text style={text}>浏览和阅读待发送 · {activityCount}</Text>
      )}
      {held && <Text style={text}>{i18n.eventAddressHeld}</Text>}
      {needsHttp && <Text style={text}>{i18n.eventHttpInfo}</Text>}
      {saved.redirected && (
        <Text style={text}>
          服务器要求跳转到别的地址，已拦下，待发送事件都还在。请改填同一主机上不会跳转的
          地址。
        </Text>
      )}
      <TextInput
        accessibilityLabel="后端地址"
        style={input}
        placeholder="https://pxread.example:18000"
        placeholderTextColor={placeholderColor}
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        value={url ?? saved.endpoint}
        onChangeText={(value) => {
          setUrl(value);
          setMessage('');
        }}
      />
      <TextInput
        accessibilityLabel="Bearer Token"
        style={input}
        secureTextEntry
        placeholderTextColor={placeholderColor}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={
          saved.hasToken ? '已保存令牌，输入新值可替换' : 'Bearer Token（可选）'
        }
        value={secret ?? ''}
        onChangeText={(value) => {
          setSecret(value);
          setMessage('');
        }}
      />
      {saved.tokenUnavailable && (
        <Text style={text}>无法读取令牌，请重新输入或移除。</Text>
      )}
      {saved.hasToken && (
        <Button style={styles.button} onPress={() => setSecret('')}>
          {secret === '' ? '保存后移除令牌' : '移除令牌'}
        </Button>
      )}
      <Button
        mode="contained"
        style={styles.button}
        disabled={busy}
        onPress={() => save(saved.enabled)}
      >
        保存配置
      </Button>
      {!!message && <Text style={text}>{message}</Text>}
      {saved.failed && <Text style={text}>{i18n.eventDeliveryFailed}</Text>}
      {isStuck && <Text style={text}>{i18n.eventNotDeliveredYet}</Text>}
      <View style={styles.row}>
        <Text style={text}>待重试 · {saved.queue.length}</Text>
        <Button
          compact
          mode="outlined"
          style={styles.button}
          disabled={
            !saved.enabled ||
            !(saved.queue.length || activityCount) ||
            held ||
            needsHttp
          }
          onPress={reporter.retry}
        >
          立即重试
        </Button>
      </View>
    </View>
  );
}
