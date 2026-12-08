/**
 * Crash/tab-kill recovery: each tab keeps its latest unsaved document in an IndexedDB database (the
 * `autosave` option) under a key of its own, so no tab replaces or deletes another tab's copy. A tab
 * that starts is offered the copies of tabs that are no longer open.
 */

export interface AutosaveRecord {
  fileName: string;
  bytes: Uint8Array;
  savedAt: number;
}

/** A copy that no open tab keeps, with its key in the database. */
export interface AutosaveCopy extends AutosaveRecord {
  key: string;
}

const STORE = 'autosave';
// shortcut: a tab frozen in the background (Android does this) or busy this long cannot answer, so its copy is offered as lost; hold a Web Lock per copy where navigator.locks exists if people meet that.
const ANSWER_MS = 200;

function open(db: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(db, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(name: string, mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open(name);
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

interface Tab {
  /** New for each page load, or the key of the copy this tab recovered. */
  key: string;
  channel: BroadcastChannel | null;
}

const tabs = new Map<string, Tab>();

function tabOf(db: string): Tab {
  let tab = tabs.get(db);
  if (!tab) {
    const t: Tab = {
      key: `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
      channel: typeof BroadcastChannel === 'function' ? new BroadcastChannel(`${db}-autosave`) : null,
    };
    // Tell a tab that starts later which copy is this one's, so it is not offered as lost.
    t.channel?.addEventListener('message', (e) => {
      if (e.data?.ask) t.channel?.postMessage({ key: t.key });
    });
    tabs.set(db, (tab = t));
  }
  return tab;
}

/** The keys of the other open tabs: each answers within ANSWER_MS. */
function openTabKeys(tab: Tab): Promise<Set<string>> {
  const keys = new Set<string>();
  const channel = tab.channel;
  if (!channel) return Promise.resolve(keys);
  const collect = (e: MessageEvent) => {
    if (typeof e.data?.key === 'string') keys.add(e.data.key);
  };
  channel.addEventListener('message', collect);
  channel.postMessage({ ask: true });
  return new Promise((resolve) =>
    setTimeout(() => {
      channel.removeEventListener('message', collect);
      resolve(keys);
    }, ANSWER_MS),
  );
}

async function allCopies(name: string): Promise<AutosaveCopy[]> {
  const db = await open(name);
  try {
    return await new Promise<AutosaveCopy[]>((resolve, reject) => {
      const copies: AutosaveCopy[] = [];
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return resolve(copies);
        copies.push({ ...(cursor.value as AutosaveRecord), key: String(cursor.key) });
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

/** Keep this tab's unsaved document in the database `db`. */
export async function saveAutosave(db: string, record: AutosaveRecord): Promise<void> {
  const { key } = tabOf(db);
  try {
    await run(db, 'readwrite', (s) => s.put(record, key));
  } catch {
    // Storage can be unavailable (private mode, quota); recovery is best effort.
  }
}

/**
 * The newest copy left by a tab that is no longer open (closed with unsaved changes, crashed or
 * killed), or null. Copies older than `maxAge` milliseconds are deleted.
 */
export async function loadAutosave(db: string, maxAge = Infinity): Promise<AutosaveCopy | null> {
  const tab = tabOf(db);
  try {
    const open = await openTabKeys(tab);
    let newest: AutosaveCopy | null = null;
    for (const copy of await allCopies(db)) {
      if (copy.key === tab.key || open.has(copy.key)) continue;
      if (Date.now() - copy.savedAt >= maxAge) void discardAutosave(db, copy);
      else if (!newest || copy.savedAt > newest.savedAt) newest = copy;
    }
    return newest;
  } catch {
    return null;
  }
}

/** Make a copy from `loadAutosave` this tab's own, once its document is open here. */
export async function adoptAutosave(db: string, copy: AutosaveCopy): Promise<void> {
  const { key: from, ...record } = copy;
  const { key } = tabOf(db);
  try {
    await run(db, 'readwrite', (s) => {
      s.delete(from);
      return s.put(record, key);
    });
  } catch {
    // Ignore: the copy stays where it was.
  }
}

/** Delete a copy from `loadAutosave`. */
export async function discardAutosave(db: string, copy: AutosaveCopy): Promise<void> {
  try {
    await run(db, 'readwrite', (s) => s.delete(copy.key));
  } catch {
    // Ignore.
  }
}

/** Delete this tab's copy: its document was saved or replaced. */
export async function clearAutosave(db: string): Promise<void> {
  const { key } = tabOf(db);
  try {
    await run(db, 'readwrite', (s) => s.delete(key));
  } catch {
    // Ignore.
  }
}
