import RNFetchBlob from 'react-native-blob-util';
import { CANCEL } from 'redux-saga';
import { getBookmarkItemKey } from './bookmarkItemKey';
import i18n from './i18n';

const DEFAULT_TIMEOUT_MS = 60000;
export const DEFAULT_MAX_BATCH = 40;

// Every request carries the API key, so it has to be encrypted. The system does
// not ensure that: it allows http in debug builds and for local hosts on iOS.
export const isHttpsUrl = (url) => /^https:\/\//i.test(url);

// RN 0.63 has no streaming fetch; everything is a plain request/response.
export const buildChatRequest = (config, messages, options = {}) => {
  const trimmedBase = (config.baseUrl || '').replace(/\/+$/, '');
  if (!isHttpsUrl(trimmedBase)) {
    throw new Error(i18n.aiSettingsHttpsRequired);
  }
  const base = trimmedBase.endsWith('/v1') ? trimmedBase : `${trimmedBase}/v1`;
  return {
    url: `${base}/chat/completions`,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      messages,
      temperature: 0.2,
      max_tokens: 2000,
      ...options,
    }),
  };
};

export const extractJsonContent = (response) => {
  const content =
    response && response.choices && response.choices[0]
      ? response.choices[0].message.content
      : null;
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('empty completion content');
  }
  const trimmed = content.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  const raw = fenced ? fenced[1] : trimmed;
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`invalid JSON from model: ${raw.slice(0, 120)}`);
  }
};

const defaultFetcher = (method, url, headers, body, timeoutMs) => {
  // A redirect could pass the API key on to another host.
  const task = RNFetchBlob.config({ followRedirect: false }).fetch(
    method,
    url,
    headers,
    body,
  );
  let timeout;
  const timer = new Promise((resolve, reject) => {
    timeout = setTimeout(() => {
      reject(new Error('LLM request timeout'));
      // Or the provider goes on with an answer nobody waits for, and bills it.
      task.cancel();
    }, timeoutMs);
  });
  const response = Promise.race([task, timer]).finally(() =>
    clearTimeout(timeout),
  );
  response.cancel = () => task.cancel();
  return response;
};

export const sendChatRequest = (
  config,
  messages,
  options,
  { fetcher = defaultFetcher, timeoutMs = DEFAULT_TIMEOUT_MS } = {},
) => {
  const { url, headers, body } = buildChatRequest(config, messages, options);
  const task = fetcher('POST', url, headers, body, timeoutMs);
  const response = task.then((res) => {
    const { status } = res.info();
    if (!status || status < 200 || status >= 300) {
      throw new Error(`LLM request failed with status ${status}`);
    }
    return JSON.parse(res.text());
  });
  // Called by redux-saga when the saga that waits for the answer is stopped.
  response[CANCEL] = () => task.cancel();
  return response;
};

// Prompt contract for P5 auto-classification: the model must answer with a
// JSON array of {id, category} preserving each item's composite key when present.
export const buildClassificationMessages = (items, categories) => {
  const sliced = items.slice(0, DEFAULT_MAX_BATCH);
  const sampleId =
    (sliced[0] && getBookmarkItemKey(sliced[0])) || 'illust:123';
  const lines = sliced.map(
    (item) =>
      `${getBookmarkItemKey(item)} | ${item.title} | ${(item.tags || []).join(
        ',',
      )} | ${item.userName}`,
  );
  return [
    {
      role: 'system',
      content: `You classify pixiv works. Assign each work exactly one category from this list: ${categories.join(
        ', ',
      )}. Respond ONLY with a JSON array like [{"id":"${sampleId}","category":"category name"}] using the exact id token before the first |.`,
    },
    {
      role: 'user',
      content: lines.join('\n'),
    },
  ];
};
