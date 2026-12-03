// Cursor-paged Firestore reads.
//
// Several admin/faculty screens used to read `limit(500)` (sometimes 1000) and
// then filter the result in the browser. That is a silent correctness ceiling:
// the 501st student, assessment or schedule row simply does not exist for the
// page, and the UI has no way to say so. The dashboard's aggregate counters
// were fixed separately; this helper is for the row reads that remain.
//
// Contract:
//   * every page is tenant-scoped by the caller's query constraints;
//   * callers pass the Firestore instance + collection path + constraints, not
//     a pre-built query, so the same constraints can be re-applied per cursor;
//   * a stable orderBy is appended automatically (default: document id) so
//     startAfter(cursor) cannot skip or repeat rows between pages;
//   * each request reads one look-ahead row, so a full final page does not
//     require an extra empty confirmation read;
//   * the caller supplies `map`, so the helper is independent of the document
//     shape and easy to test with a fake reader.
//
// It deliberately does not hide read cost: onTruncated reports when maxPages
// stopped the walk so the UI can mark the result partial instead of silently
// incomplete.

import {
  collection,
  documentId,
  getDocs,
  limit as firestoreLimit,
  orderBy,
  query,
  startAfter,
  type DocumentData,
  type Firestore,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';

export const DEFAULT_PAGE_SIZE = 200;
export const DEFAULT_MAX_PAGES = 25;

export interface PagedReadOptions<T> {
  /** Firestore instance (the app uses a named `default` database). */
  db: Firestore;
  /** Collection path, e.g. `students` or `colleges/{id}/students`. */
  path: string;
  /** Tenant/cohort constraints. Do not include orderBy/limit/startAfter. */
  constraints?: QueryConstraint[];
  /** Documents per request. Defaults to 200. */
  pageSize?: number;
  /** Safety stop for runaway collections. Defaults to 25 (5,000 docs at 200). */
  maxPages?: number;
  /**
   * Stable cursor field. Defaults to document id, which always exists.
   * Ignored when the caller already supplies an explicit orderBy, because a
   * duplicate orderBy on the same field is rejected by Firestore.
   */
  cursorField?: string;
  /** Map one Firestore document to the caller's row shape. */
  map: (snapshot: QueryDocumentSnapshot<DocumentData>) => T;
  /**
   * Build one page query. The default uses the Firebase SDK; tests inject a
   * pure builder so the cursor loop can run without a Firestore client.
   */
  buildQuery?: (constraints: QueryConstraint[]) => unknown;
  /** Injectable for tests; production uses the Firebase SDK. */
  readPage?: (pageQuery: unknown) => Promise<{ docs: Array<QueryDocumentSnapshot<DocumentData>> }>;
}

export interface PagedReadResult<T> {
  rows: T[];
  pages: number;
  truncated: boolean;
}

function positiveInteger(value: number | undefined, fallback: number): number {
  const n = Math.floor(Number(value))
  return Number.isFinite(n) && n > 0 ? n : fallback
}

/**
 * Read every document matching `constraints`, following cursors until the
 * collection is exhausted or `maxPages` is reached. Rows are returned in
 * cursor order; the caller applies any display ordering.
 */
export async function readAllPages<T>({
  db,
  path,
  constraints = [],
  pageSize = DEFAULT_PAGE_SIZE,
  maxPages = DEFAULT_MAX_PAGES,
  cursorField,
  map,
  buildQuery,
  readPage,
}: PagedReadOptions<T>): Promise<PagedReadResult<T>> {
  const size = positiveInteger(pageSize, DEFAULT_PAGE_SIZE)
  const pageCap = positiveInteger(maxPages, DEFAULT_MAX_PAGES)

  // Callers may pass a display orderBy (e.g. newest first). Firestore rejects
  // duplicate orderBy fields, so detect an existing orderBy and use it as the
  // cursor, appending a document-id tie-breaker only when the cursor is not
  // already the document id. The caller's limit is replaced by pageSize + 1;
  // otherwise a caller's limit would truncate every page.
  const orderByField = (constraint: QueryConstraint): string | null => {
    if (constraint.type !== 'orderBy') return null
    const field = (constraint as unknown as { _field?: { segments?: string[]; _internalPath?: { segments?: string[] } } })._field
    const segments = field?.segments ?? field?._internalPath?.segments
    if (!segments || segments.length === 0) return null
    return segments.join('.')
  }
  const callerOrderBys = constraints.filter((c) => c.type === 'orderBy')
  const callerOrderFields = callerOrderBys
    .map(orderByField)
    .filter((field): field is string => Boolean(field))
  const filters = constraints.filter((c) => c.type !== 'orderBy' && c.type !== 'limit')
  const hasDocumentIdOrder = callerOrderFields.some((field) => field === '__name__')
  const cursorConstraints: QueryConstraint[] = [...callerOrderBys]
  if (callerOrderBys.length === 0) {
    cursorConstraints.push(
      cursorField && cursorField !== '__name__' ? orderBy(cursorField) : orderBy(documentId())
    )
  } else if (
    !hasDocumentIdOrder &&
    callerOrderFields.length === callerOrderBys.length
  ) {
    // A stable tie-breaker is required when the caller's ordering is not
    // unique (two materials can share createdAt; two schedules can share a
    // date). Without it a cursor can skip or repeat rows across pages. Match
    // the caller's final direction, which is also Firestore's implicit
    // __name__ direction. If a constraint cannot be introspected, do not risk
    // a duplicate-field orderBy; the caller's ordering still applies.
    const last = callerOrderBys[callerOrderBys.length - 1] as unknown as {
      _direction?: 'asc' | 'desc'
    }
    cursorConstraints.push(orderBy(documentId(), last._direction === 'desc' ? 'desc' : 'asc'))
  }

  // Build lazily. Tests inject `buildQuery`, so no production Firestore
  // client is touched unless the default path actually needs it.
  const makeQuery =
    buildQuery ??
    ((pageConstraints: QueryConstraint[]) => {
      if (!db) throw new Error('readAllPages: a Firestore instance is required')
      return query(collection(db, path), ...pageConstraints)
    })
  const read = readPage ?? (async (pageQuery: unknown) => getDocs(pageQuery as ReturnType<typeof query>))

  const rows: T[] = []
  let last: QueryDocumentSnapshot<DocumentData> | null = null
  let pages = 0
  let truncated = false

  while (pages < pageCap) {
    // Read one extra document as a look-ahead. If it arrives, another page
    // exists; if not, this is the end and no empty confirmation read is spent.
    const pageConstraints: QueryConstraint[] = [...filters, ...cursorConstraints]
    if (last) pageConstraints.push(startAfter(last))
    // The limit is applied last so the cursor bound is part of the query
    // before the page size, matching the SDK's own ordering expectations.
    pageConstraints.push(firestoreLimit(size + 1))
    const snapshot = await read(makeQuery(pageConstraints))
    pages += 1
    const pageDocs = snapshot.docs as Array<QueryDocumentSnapshot<DocumentData>>
    const hasMore = pageDocs.length > size
    const visible = hasMore ? pageDocs.slice(0, size) : pageDocs
    rows.push(...visible.map((docSnap) => map(docSnap)))
    if (!hasMore) {
      last = null
      break
    }
    last = visible[visible.length - 1]
  }

  if (last) {
    truncated = true
    console.warn(
      `[firestorePagination] ${path} stopped after ${pageCap} pages ` +
        `(${rows.length} rows). The view may be partial; narrow the filters or raise maxPages.`
    )
  }

  return { rows, pages, truncated }
}

/** Convenience wrapper: callers that only need the rows. */
export async function readAllRows<T>(options: PagedReadOptions<T>): Promise<T[]> {
  return (await readAllPages(options)).rows
}

/** Convenience wrapper: map raw `{ id, data }` snapshots. */
export function mapDocument<T extends DocumentData>(id: string, data: T): T & { id: string } {
  return { id, ...data }
}