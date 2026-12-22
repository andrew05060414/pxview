import {
  BACKUP_DATA_KEYS,
  parseAndValidateBackup,
} from '../../src/common/helpers/backupParser';

const buildFullLegacyBackup = () => ({
  appVersion: '5.3.5',
  createdAt: '2026-09-01T00:00:00.000Z',
  data: {
    readingSettings: { mode: 'scroll' },
    saveImageSettings: { fileName: 'WORK_ID' },
    initialScreenSettings: { routeName: 'Recommended' },
    likeButtonSettings: { actionType: 'public' },
    trendingSearchSettings: { isShowTrendingSearch: true },
    highlightTags: ['miku'],
    muteSettings: { isHideMuteOnSearchResult: true },
    muteTags: ['spam'],
    muteUsers: [{ id: '42', name: 'Artist' }],
    novelSettings: { fontSize: 16 },
    novelRankingSettings: { language: 'zh-CN' },
    theme: { name: 'dark' },
    searchHistory: { items: ['vocaloid'] },
  },
});

describe('parseAndValidateBackup', () => {
  it('validates and normalizes all 13 keys from a legacy full backup', () => {
    const raw = JSON.stringify(buildFullLegacyBackup());
    const result = parseAndValidateBackup(raw);

    expect(result.valid).toBe(true);
    expect(result.error).toBeNull();
    expect(result.appVersion).toBe('5.3.5');
    expect(Object.keys(result.data).sort()).toEqual(
      [...BACKUP_DATA_KEYS].sort(),
    );
    expect(result.data.readingSettings).toEqual({ mode: 'scroll' });
    expect(result.data.saveImageSettings).toEqual({ fileName: 'WORK_ID' });
    expect(result.data.initialScreenSettings).toEqual({
      routeName: 'Recommended',
    });
    expect(result.data.likeButtonSettings).toEqual({ actionType: 'public' });
    expect(result.data.trendingSearchSettings).toEqual({
      isShowTrendingSearch: true,
    });
    expect(result.data.highlightTags).toEqual({ items: ['miku'] });
    expect(result.data.muteSettings).toEqual({
      isHideMuteOnSearchResult: true,
    });
    expect(result.data.muteTags).toEqual({ items: ['spam'] });
    expect(result.data.muteUsers).toEqual({
      items: [{ id: '42', name: 'Artist' }],
    });
    expect(result.data.novelSettings).toEqual({ fontSize: 16 });
    expect(result.data.novelRankingSettings).toEqual({ language: 'zh-CN' });
    expect(result.data.theme).toEqual({ name: 'dark' });
    expect(result.data.searchHistory).toEqual({ items: ['vocaloid'] });
  });

  it('returns only present keys for a partial backup so missing keys are untouched', () => {
    const raw = JSON.stringify({
      appVersion: '5.3.5',
      data: {
        theme: { name: 'light' },
        searchHistory: { items: ['landscape'] },
      },
    });
    const result = parseAndValidateBackup(raw);

    expect(result.valid).toBe(true);
    expect(Object.keys(result.data).sort()).toEqual(['searchHistory', 'theme']);
    expect(result.data.theme).toEqual({ name: 'light' });
    expect(result.data.searchHistory).toEqual({ items: ['landscape'] });
  });

  it('rejects malformed JSON, non-backup payloads, and invalid slices', () => {
    const invalidInputs = [
      '',
      '   ',
      null,
      '{not-json',
      JSON.stringify([]),
      JSON.stringify({ appVersion: '6.0.0' }),
      JSON.stringify({ appVersion: '6.0.0', data: 'bad' }),
      JSON.stringify({
        appVersion: '6.0.0',
        data: { theme: { name: 'dark' }, searchHistory: { items: [123] } },
      }),
      JSON.stringify({
        appVersion: '6.0.0',
        data: { theme: { name: 'dark' }, muteUsers: [null] },
      }),
      JSON.stringify({
        appVersion: '6.0.0',
        data: { theme: { name: 'dark' }, muteUsers: { items: [{ id: ' ' }] } },
      }),
      JSON.stringify({
        appVersion: '6.0.0',
        data: { readingSettings: ['not-an-object'] },
      }),
    ];

    invalidInputs.forEach((input) => {
      const result = parseAndValidateBackup(input);
      expect(result.valid).toBe(false);
      expect(result.data).toBeNull();
    });
  });
});
