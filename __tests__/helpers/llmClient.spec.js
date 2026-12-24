import RNFetchBlob from 'react-native-blob-util';
import en from '../../src/common/constants/strings/en.json';
import {
  buildChatRequest,
  extractJsonContent,
  sendChatRequest,
  buildClassificationMessages,
} from '../../src/common/helpers/llmClient';

jest.mock('react-native-blob-util', () => ({
  __esModule: true,
  default: { config: jest.fn().mockReturnThis(), fetch: jest.fn() },
}));

const config = {
  baseUrl: 'https://api.example.com',
  model: 'gpt-4o-mini',
  apiKey: 'sk-test',
};

describe('llmClient', () => {
  test('builds chat request url with /v1 appended once', () => {
    const request = buildChatRequest(config, []);
    expect(request.url).toBe('https://api.example.com/v1/chat/completions');
    expect(request.headers.Authorization).toBe('Bearer sk-test');
    const withV1 = buildChatRequest(
      { ...config, baseUrl: 'https://api.example.com/v1/' },
      [],
    );
    expect(withV1.url).toBe('https://api.example.com/v1/chat/completions');
  });

  test.each([
    'http://api.example.com/v1',
    'HTTP://8.8.8.8:11434',
    'http://192.168.1.2@api.example.com',
    'api.example.com',
    '',
    undefined,
  ])('never sends the API key to the address %s', (baseUrl) => {
    RNFetchBlob.fetch.mockClear();
    expect(() => sendChatRequest({ ...config, baseUrl }, [], {})).toThrow(
      en.backendUrlNotAllowed,
    );
    expect(RNFetchBlob.fetch).not.toHaveBeenCalled();
  });

  test.each(['http://192.168.1.2:11434', 'https://api.example.com'])(
    'does not pass the API key on when the server %s redirects',
    async (baseUrl) => {
      RNFetchBlob.config.mockClear();
      RNFetchBlob.fetch.mockResolvedValueOnce({
        info: () => ({ status: 307 }),
        text: () => '',
      });
      await expect(
        sendChatRequest({ ...config, baseUrl }, [], {}),
      ).rejects.toThrow(/status 307/);
      expect(RNFetchBlob.fetch.mock.lastCall[1]).toBe(
        `${baseUrl}/v1/chat/completions`,
      );
      expect(RNFetchBlob.config.mock.calls).toEqual([
        [{ followRedirect: false }],
      ]);
    },
  );

  test('request body includes model, messages and defaults', () => {
    const messages = [{ role: 'user', content: 'hi' }];
    const { body } = buildChatRequest(config, messages);
    const parsed = JSON.parse(body);
    expect(parsed.model).toBe('gpt-4o-mini');
    expect(parsed.messages).toEqual(messages);
    expect(parsed.temperature).toBe(0.2);
  });

  test('extracts plain and fenced json content', () => {
    expect(
      extractJsonContent({
        choices: [{ message: { content: '[{"id":"1","category":"a"}]' } }],
      }),
    ).toEqual([{ id: '1', category: 'a' }]);
    expect(
      extractJsonContent({
        choices: [{ message: { content: '```json\n[{"id":"2"}]\n```' } }],
      }),
    ).toEqual([{ id: '2' }]);
  });

  test('extractJsonContent throws on garbage', () => {
    expect(() =>
      extractJsonContent({ choices: [{ message: { content: 'not json' } }] }),
    ).toThrow(/invalid JSON/);
    expect(() => extractJsonContent({})).toThrow(/empty completion/);
  });

  test('sendChatRequest parses success and throws on http error', async () => {
    const fetcher = jest.fn(() =>
      Promise.resolve({
        info: () => ({ status: 200 }),
        text: () =>
          JSON.stringify({ choices: [{ message: { content: 'ok' } }] }),
      }),
    );
    const response = await sendChatRequest(config, [], {}, { fetcher });
    expect(response.choices[0].message.content).toBe('ok');
    expect(fetcher).toHaveBeenCalledWith(
      'POST',
      'https://api.example.com/v1/chat/completions',
      expect.objectContaining({ 'Content-Type': 'application/json' }),
      expect.any(String),
      60000,
    );

    const failing = jest.fn(() =>
      Promise.resolve({
        info: () => ({ status: 401 }),
        text: () => '{}',
      }),
    );
    await expect(
      sendChatRequest(config, [], {}, { fetcher: failing }),
    ).rejects.toThrow(/status 401/);
  });

  test('buildClassificationMessages caps batches and lists fields', () => {
    const items = Array.from({ length: 50 }, (_, i) => ({
      id: String(i),
      title: `t${i}`,
      tags: ['x'],
      userName: 'u',
    }));
    const messages = buildClassificationMessages(items, ['a', 'b']);
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('system');
    expect(messages[0].content).toContain('a, b');
    expect(messages[1].content.split('\n')).toHaveLength(40);
    expect(messages[1].content).toContain('0 | t0 | x | u');
  });

  test('buildClassificationMessages uses type:id composite keys when item type is present', () => {
    const items = [
      { id: '123', type: 'illust', title: 'Pic', tags: ['art'], userName: 'A' },
      { id: '123', type: 'novel', title: 'Story', tags: ['fic'], userName: 'B' },
    ];
    const messages = buildClassificationMessages(items, ['Art', 'Story']);
    expect(messages[0].content).toContain('"id":"illust:123"');
    expect(messages[1].content).toContain('illust:123 | Pic');
    expect(messages[1].content).toContain('novel:123 | Story');
  });

  describe('time limit', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    test('stops the request itself when it takes too long', async () => {
      const task = new Promise(() => {});
      task.cancel = jest.fn();
      RNFetchBlob.fetch.mockReturnValue(task);
      const response = sendChatRequest(config, [], {}, { timeoutMs: 1000 });
      const result = expect(response).rejects.toThrow('LLM request timeout');
      await jest.advanceTimersByTimeAsync(999);
      expect(task.cancel).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      await result;
      expect(task.cancel).toHaveBeenCalledTimes(1);
    });

    test('leaves an answered request alone', async () => {
      const task = Promise.resolve({
        info: () => ({ status: 200 }),
        text: () => '{"ok":true}',
      });
      task.cancel = jest.fn();
      RNFetchBlob.fetch.mockReturnValue(task);
      await expect(
        sendChatRequest(config, [], {}, { timeoutMs: 1000 }),
      ).resolves.toEqual({ ok: true });
      await jest.advanceTimersByTimeAsync(1000);
      expect(task.cancel).not.toHaveBeenCalled();
    });
  });
});
