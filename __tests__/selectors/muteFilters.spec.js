import assert from 'assert';
import {
  EMPTY_ITEMS,
  getNonMutedTagsAndUsersItems as filterWorks,
  getNonMutedUsersItems as filterUsers,
  getNonMutedTagsItems as filterTags,
} from '../../src/common/selectors/muteFilters';

const tag = (name, translated_name) => ({ name, translated_name });
const work = (id, ...tags) => ({ user: { id }, tags });

test('work, user and trending feeds preserve order, item identity and exact matches', () => {
  const items = [
    work(1, tag('sky', 'Sky')),
    work('2', tag('空', 'sky')),
    work(2, tag('Sky')),
    work(3, tag('untouched')),
    work('2', tag('Sky')),
  ];
  const users = [{ id: 2 }];
  const tags = ['sky'];
  const filtered = filterWorks(true, items, tags, users);
  assert.strictEqual(filtered.length, 2);
  assert.strictEqual(filtered[0], items[3]);
  assert.strictEqual(filtered[1], items[4]);
  assert.deepStrictEqual(filterUsers(true, items, users), [
    items[0], items[1], items[3], items[4],
  ]);
  const trending = [
    { tag: 'sky' }, { tag: '空', translated_name: 'sky' }, { tag: 'Sky' },
  ];
  const kept = filterTags(trending, tags);
  assert.strictEqual(kept.length, 1);
  assert.strictEqual(kept[0], trending[2]);
});

test('disabled, empty, and legacy restored mute lists retain previous behavior', () => {
  const items = [work(1, tag('ell')), work(2, tag('else'))];
  assert.strictEqual(filterWorks(false, items, null, null), items);
  assert.strictEqual(filterUsers(false, items, null), items);
  assert.strictEqual(filterWorks(true, [], null, null), EMPTY_ITEMS);
  assert.strictEqual(filterUsers(true, null, null), EMPTY_ITEMS);
  assert.strictEqual(filterTags([], null), EMPTY_ITEMS);
  assert.deepStrictEqual(filterWorks(true, items, 'hello', []), [items[1]]);
  assert.deepStrictEqual(filterWorks(true, items, [], []), items);
  assert.deepStrictEqual(filterUsers(true, [{}], []), [{}]);
  assert.deepStrictEqual(filterUsers(true, [work(NaN)], [{ id: NaN }]), [work(NaN)]);
  assert.deepStrictEqual(filterTags([{ tag: NaN }], [NaN]), []);
});

test('replacing either list invalidates just that input; switching back uses the right data', () => {
  const items = [work(1, tag('a')), work(2, tag('b')), work(3, tag('c'))];
  const firstTags = ['a'];
  const firstUsers = [{ id: 2 }];
  assert.deepStrictEqual(filterWorks(true, items, firstTags, firstUsers), [items[2]]);
  assert.deepStrictEqual(filterWorks(true, items, ['b'], firstUsers), [items[0], items[2]]);
  assert.deepStrictEqual(filterWorks(true, items, firstTags, [{ id: 3 }]), [items[1]]);
  assert.deepStrictEqual(filterWorks(true, items, [], []), items);
  assert.deepStrictEqual(filterWorks(true, items, firstTags, firstUsers), [items[2]]);
});

test('all three filters agree with linear reference scans on generated mixed-type fixtures', () => {
  const ids = [0, 1, '1', 2, '2', NaN, undefined];
  const names = ['a', 'A', 'b', '星', '', undefined, null, NaN];
  let seed = 612;
  const next = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  const pick = (values) => values[next(values.length)];
  for (let i = 0; i < 200; i += 1) {
    const items = Array.from({ length: 1 + next(16) }, () =>
      work(pick(ids), ...Array.from({ length: next(5) }, () => tag(pick(names), pick(names)))),
    );
    const users = Array.from({ length: next(9) }, () => ({ id: pick(ids) }));
    const tags = Array.from({ length: next(9) }, () => pick(names));
    const mutedUser = (x) => users.some(({ id }) => id === x.user.id);
    const mutedTag = (x) => tags.includes(x.name) || tags.includes(x.translated_name);
    const expected = items.filter((x) => !mutedUser(x) && !x.tags.some(mutedTag));
    const result = filterWorks(true, items, tags, users);
    assert.strictEqual(result.length, expected.length);
    result.forEach((value, j) => assert.strictEqual(value, expected[j]));
    assert.deepStrictEqual(filterUsers(true, items, users), items.filter((x) => !mutedUser(x)));
    const trending = names.map((name) => ({ tag: name, translated_name: pick(names) }));
    assert.deepStrictEqual(filterTags(trending, tags),
      trending.filter((x) => !tags.includes(x.tag) && !tags.includes(x.translated_name)));
  }
});
