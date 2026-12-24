import { runSaga } from 'redux-saga';
import pixiv from '../../src/common/helpers/apiClient';
import { handleFetchSearchIllusts } from '../../src/common/sagas/searchIllusts';
import { handleFetchSearchNovels } from '../../src/common/sagas/searchNovels';

const NOT_FOUND = { error: { user_message: 'not found', message: '' } };

describe.each([
  {
    name: 'illust',
    handler: handleFetchSearchIllusts,
    listMethod: 'searchIllust',
    detailMethod: 'illustDetail',
    emptyPage: { illusts: [], next_url: null },
    success: 'PIXIV/SEARCH_ILLUSTS_SUCCESS',
    failure: 'PIXIV/SEARCH_ILLUSTS_FAILURE',
  },
  {
    name: 'novel',
    handler: handleFetchSearchNovels,
    listMethod: 'searchNovel',
    detailMethod: 'novelDetail',
    emptyPage: { novels: [], next_url: null },
    success: 'PIXIV/SEARCH_NOVELS_SUCCESS',
    failure: 'PIXIV/SEARCH_NOVELS_FAILURE',
  },
])('$name search without hits', (search) => {
  let detail;

  const run = async (word) => {
    const dispatched = [];
    await runSaga(
      {
        dispatch: (action) => dispatched.push(action),
        getState: () => ({ auth: { user: { id: 1 } } }),
      },
      search.handler,
      { payload: { navigationStateKey: 'search-1', word, options: {} } },
    ).toPromise();
    return dispatched;
  };

  beforeEach(() => {
    jest.spyOn(pixiv, search.listMethod).mockResolvedValue(search.emptyPage);
    detail = jest.spyOn(pixiv, search.detailMethod);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test.each(['123', ' 123 '])('finds the work by its id (%j)', async (word) => {
    detail.mockResolvedValue({
      [search.name]: { id: 123, visible: true, user: { id: 1 } },
    });

    const [result] = await run(word);

    expect(detail).toHaveBeenCalledWith(123);
    expect(result).toMatchObject({
      type: search.success,
      payload: { items: [123] },
    });
  });

  test('does not look up a keyword that only starts with a digit', async () => {
    detail.mockResolvedValue({
      [search.name]: { id: 2, visible: true, user: { id: 1 } },
    });

    const dispatched = await run('2B xyzabc');

    expect(detail).not.toHaveBeenCalled();
    expect(dispatched).toEqual([
      expect.objectContaining({
        type: search.success,
        payload: expect.objectContaining({ items: [] }),
      }),
    ]);
  });

  test('has no results when no work has the id', async () => {
    detail.mockRejectedValue(NOT_FOUND);

    const dispatched = await run('123');

    expect(dispatched).toEqual([
      expect.objectContaining({
        type: search.success,
        payload: expect.objectContaining({ items: [] }),
      }),
    ]);
  });

  test('fails when the connection is lost during the lookup', async () => {
    detail.mockRejectedValue('Network request failed');

    const [result] = await run('123');

    expect(result.type).toBe(search.failure);
  });
});
