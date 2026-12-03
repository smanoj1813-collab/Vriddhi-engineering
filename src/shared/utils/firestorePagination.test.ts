import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAllPages, type PagedReadOptions } from './firestorePagination.ts';

// The helper accepts an injected query builder + page reader, so the cursor
// contract can be tested without a Firestore emulator. The fake mirrors the
// parts of the SDK the helper uses: query()/orderBy()/limit()/startAfter() are
// opaque arguments, and the reader decides which slice to return.
type FakeDoc = { id: string; data: () => { n: number } };
type Options = PagedReadOptions<{ id: string; n: number }>;

function fakeReader(total: number, pageSize = 200) {
  const calls: unknown[][] = [];
  const readPage = (async (pageQuery: unknown) => {
    calls.push([pageQuery]);
    // Each call is one page request; the fake hands back sequential docs.
    const pageIndex = calls.length - 1;
    const size = pageSize;
    const start = pageIndex * size;
    // The helper asks for pageSize + 1 look-ahead rows.
    const docs = Array.from(
      { length: Math.max(0, Math.min(size + 1, total - start)) },
      (_, i) => ({
        id: `doc-${start + i}`,
        data: () => ({ n: start + i }),
      })
    );
    return { docs };
  }) as unknown as Options['readPage'];
  const buildQuery = (constraints: unknown[]) => ({ constraints });
  return { calls, readPage, buildQuery };
}

const map = ((doc: FakeDoc) => ({ id: doc.id, n: doc.data().n })) as Options['map'];

test('walks every page until the collection is exhausted', async () => {
  const { calls, readPage, buildQuery } = fakeReader(450, 200);
  const result = await readAllPages({
    db: {} as never,
    path: 'students',
    pageSize: 200,
    map,
    buildQuery: buildQuery as never,
    readPage,
  });
  assert.equal(result.rows.length, 450);
  assert.equal(result.pages, 3);
  assert.equal(result.truncated, false);
  assert.equal(result.rows[0].id, 'doc-0');
  assert.equal(result.rows[449].id, 'doc-449');
  assert.equal(calls.length, 3);
});

test('reports truncation when the page cap is reached', async () => {
  const original = console.warn;
  const warnings: string[] = [];
  console.warn = (...args: unknown[]) => warnings.push(String(args[0]));
  try {
    const { readPage, buildQuery } = fakeReader(10_000, 100);
    const result = await readAllPages({
      db: {} as never,
      path: 'students',
      pageSize: 100,
      maxPages: 2,
      map,
      buildQuery: buildQuery as never,
      readPage,
    });
    assert.equal(result.rows.length, 200);
    assert.equal(result.pages, 2);
    assert.equal(result.truncated, true);
    assert.match(warnings[0], /students/);
    assert.match(warnings[0], /partial/);
  } finally {
    console.warn = original;
  }
});

test('an exact multiple of the page size ends without an extra empty read', async () => {
  const { calls, readPage, buildQuery } = fakeReader(400, 200);
  const result = await readAllPages({
    db: {} as never,
    path: 'students',
    pageSize: 200,
    map,
    buildQuery: buildQuery as never,
    readPage,
  });
  assert.equal(result.rows.length, 400);
  // The look-ahead row lets the helper see the end of an exact multiple
  // without spending an empty confirmation read.
  assert.equal(result.pages, 2);
  assert.equal(result.truncated, false);
  assert.equal(calls.length, 2);
});

test('invalid pagination inputs fall back to safe defaults', async () => {
  const { readPage, buildQuery } = fakeReader(3, 200);
  const result = await readAllPages({
    db: {} as never,
    path: 'students',
    pageSize: 0,
    maxPages: -1,
    map,
    buildQuery: buildQuery as never,
    readPage,
  });
  assert.equal(result.rows.length, 3);
  assert.equal(result.truncated, false);
});

test('constraints are re-applied on every page and a cursor is appended', async () => {
  const seen: unknown[] = [];
  const buildQuery = (constraints: unknown[]) => {
    seen.push(constraints);
    return { constraints };
  };
  let call = 0;
  const readPage = (async () => {
    call += 1;
    // Two full pages of two plus look-ahead, then a short final page.
    const count = call < 3 ? 3 : 1;
    return {
      docs: Array.from({ length: count }, (_, i) => ({
        id: `d${call}-${i}`,
        data: () => ({ n: i }),
      })),
    };
  }) as unknown as Options['readPage'];
  await readAllPages({
    db: {} as never,
    path: 'students',
    pageSize: 2,
    maxPages: 3,
    constraints: [{ kind: 'tenant' } as never],
    map,
    buildQuery: buildQuery as never,
    readPage,
  });
  assert.equal(seen.length, 3);
  const pages = seen as Array<Array<{ kind?: string }>>;
  assert.equal(pages[0][0].kind, 'tenant', 'tenant constraint must survive every page');
  assert.equal(pages[1][0].kind, 'tenant');
  assert.equal(pages[2][0].kind, 'tenant');
  // orderBy + limit on page one; orderBy + limit + startAfter afterwards.
  assert.ok(pages[0].length >= 3);
  assert.ok(pages[1].length > pages[0].length, 'page 2 must carry the cursor');
  assert.ok(pages[2].length > pages[0].length, 'page 3 must carry the cursor');
  // Constraints may carry their own orderBy; the helper must not append a
  // second orderBy on the same field, which Firestore rejects.
  const orderBys = (pages[0] as Array<{ type?: string }>).filter((c) => c?.type === 'orderBy');
  assert.equal(orderBys.length, 1, 'one stable cursor orderBy per page');
});

test('a caller orderBy is reused as the cursor when it is explicit', async () => {
  const { orderBy, limit } = await import('firebase/firestore');
  const seen: Array<Array<{ type?: string; _field?: { segments?: string[] }; _direction?: string }>> = [];
  const buildQuery = (constraints: unknown[]) => {
    seen.push(constraints as typeof seen[number]);
    return { constraints };
  };
  const readPage = (async () => ({
    docs: [
      { id: 'a', data: () => ({ n: 1 }) },
      { id: 'b', data: () => ({ n: 2 }) },
    ],
  })) as unknown as Options['readPage'];
  await readAllPages({
    db: {} as never,
    path: 'materials',
    constraints: [orderBy('createdAt', 'desc'), limit(1)],
    pageSize: 2,
    maxPages: 1,
    map,
    buildQuery: buildQuery as never,
    readPage,
  });
  const constraints = seen[0];
  const orderBys = constraints.filter((c) => c?.type === 'orderBy');
  // The caller's explicit ordering is the cursor plus a document-id
  // tie-breaker. The caller's own limit is stripped (the helper applies
  // pageSize + 1).
  assert.equal(orderBys.length, 2);
  assert.deepEqual(orderBys[0]._field?.segments, ['createdAt']);
  assert.equal(orderBys[0]._direction, 'desc');
  assert.deepEqual(orderBys[1]._field?.segments, ['__name__']);
  assert.equal(orderBys[1]._direction, 'desc');
  const limits = constraints.filter((c) => c?.type === 'limit');
  assert.equal(limits.length, 1);
  assert.equal((limits[0] as unknown as { _limit: number })._limit, 3);
});

test('a tenant filter combines with the cursor orderBy', async () => {
  const { where, orderBy } = await import('firebase/firestore');
  const seen: unknown[][] = [];
  const buildQuery = (constraints: unknown[]) => {
    seen.push(constraints);
    return { constraints };
  };
  let call = 0;
  const readPage = (async () => {
    call += 1;
    // Two pages of two docs; each page carries the look-ahead row.
    const docs = call === 1
      ? Array.from({ length: 3 }, (_, i) => ({ id: `a${i}`, data: () => ({ n: i }) }))
      : [{ id: 'b0', data: () => ({ n: 3 }) }];
    return { docs };
  }) as unknown as Options['readPage'];
  await readAllPages({
    db: {} as never,
    path: 'classSessions',
    constraints: [where('collegeId', '==', 'c1'), orderBy('date')],
    pageSize: 2,
    map,
    buildQuery: buildQuery as never,
    readPage,
  });
  assert.equal(seen.length, 2);
  const first = seen[0] as Array<{ type?: string }>;
  assert.ok(first.some((c) => c?.type === 'where'));
  assert.equal(first.filter((c) => c?.type === 'orderBy').length, 2);
  assert.ok((seen[1] as unknown[]).length > first.length, 'second page carries the cursor');
});