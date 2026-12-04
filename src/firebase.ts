import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  memoryLocalCache,
  disableNetwork,
  enableNetwork,
  doc,
  setDoc,
  getDoc,
  getDocFromServer,
  deleteDoc,
  collection,
  getDocs,
  Firestore,
} from 'firebase/firestore';
import config from '../firebase-applet-config.json';

const app = getApps().length > 0 ? getApp() : initializeApp(config);
export const auth = getAuth(app);

function createFirestoreInstance(): Firestore {
  const dbId = config.firestoreDatabaseId || undefined;
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        ignoreUndefinedProperties: true,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      dbId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        {
          experimentalAutoDetectLongPolling: true,
          ignoreUndefinedProperties: true,
          localCache: memoryLocalCache(),
        },
        dbId
      );
    } catch {
      return dbId ? getFirestore(app, dbId) : getFirestore(app);
    }
  }
}

export const db = createFirestoreInstance();

// Suppress noisy offline/unavailable Firestore backend connection error logs in preview environments
if (typeof window !== 'undefined' && typeof console !== 'undefined') {
  const origError = console.error;
  console.error = (...args: any[]) => {
    const joined = args.map(a => String(a || '')).join(' ');
    if (
      joined.includes('Cloud Firestore backend') ||
      joined.includes('Could not reach') ||
      joined.includes('ERR_CONNECTION_REFUSED') ||
      joined.includes('Failed to obtain primary lease') ||
      joined.includes('Backfill Indexes')
    ) {
      return; // Silently handle offline/unavailable Firestore backend and multi-tab leases in preview sandbox
    }
    origError(...args);
  };
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function isOfflineOrNetworkError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as any).code).toLowerCase() : '';
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    msg.includes('client is offline') ||
    msg.includes('could not reach cloud firestore backend') ||
    msg.includes('network') ||
    msg.includes('failed to fetch')
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  options?: { rethrow?: boolean }
): FirestoreErrorInfo {
  const message = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: message,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };

  if (isOfflineOrNetworkError(error)) {
    console.warn(`Firestore offline fallback (${operationType} ${path || ''}):`, message);
  } else {
    console.error('Firestore Error: ', JSON.stringify(errInfo));
  }

  if (options?.rethrow) {
    throw new Error(JSON.stringify(errInfo));
  }
  return errInfo;
}

let connectionValidated = false;
let offlineBackoffUntil = 0;
let networkDisabledByOffline = false;
let connectionValidationPromise: Promise<boolean> | null = null;

const OFFLINE_BACKOFF_MS = 60_000;

export function markBackendUnavailable(cooldownMs: number = OFFLINE_BACKOFF_MS): void {
  offlineBackoffUntil = Date.now() + cooldownMs;
}

export function clearBackendBackoff(): void {
  offlineBackoffUntil = 0;
}

export function isCloudSyncAvailable(options?: { force?: boolean }): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  if (!options?.force) {
    if (Date.now() < offlineBackoffUntil) {
      return false;
    }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return false;
    }
  }
  return true;
}

async function ensureFirestoreNetworkEnabled(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  if (networkDisabledByOffline) {
    try {
      await enableNetwork(db);
      networkDisabledByOffline = false;
    } catch {
      // Ignore network toggle errors
    }
  }
}

// Validate connection to Firestore (only when browser reports online)
export async function validateFirestoreConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (!networkDisabledByOffline) {
      networkDisabledByOffline = true;
      void disableNetwork(db).catch(() => {});
    }
    return false;
  }
  if (connectionValidationPromise) {
    return connectionValidationPromise;
  }

  connectionValidationPromise = (async () => {
    try {
      await ensureFirestoreNetworkEnabled();
      await getDocFromServer(doc(db, 'test', 'connection'));
      connectionValidated = true;
      clearBackendBackoff();
      return true;
    } catch (error) {
      if (isOfflineOrNetworkError(error)) {
        markBackendUnavailable();
        console.warn('Firestore offline notice: Operating with local offline cache until backend is reachable.');
        return false;
      }
      // Permission error on test/connection still confirms backend reachability
      const msg = error instanceof Error ? error.message.toLowerCase() : '';
      const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as any).code).toLowerCase() : '';
      if (code === 'permission-denied' || msg.includes('permission') || msg.includes('missing or insufficient')) {
        connectionValidated = true;
        clearBackendBackoff();
        return true;
      }
      return false;
    } finally {
      connectionValidationPromise = null;
    }
  })();

  return connectionValidationPromise;
}

if (typeof window !== 'undefined') {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    networkDisabledByOffline = true;
    void disableNetwork(db).catch(() => {});
  } else {
    // Defer startup validation slightly so initial bundle/assets settle cleanly
    window.setTimeout(() => {
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        void validateFirestoreConnection();
      }
    }, 1200);
  }

  window.addEventListener('offline', () => {
    markBackendUnavailable();
    if (!networkDisabledByOffline) {
      networkDisabledByOffline = true;
      void disableNetwork(db).catch(() => {});
    }
  });

  window.addEventListener('online', () => {
    clearBackendBackoff();
    void ensureFirestoreNetworkEnabled().then(() => {
      if (!connectionValidated) {
        void validateFirestoreConnection();
      }
    });
  });
}

export const DEFAULT_CLOUD_USER_EMAIL = 'aboe13m15z20@gmail.com';

export interface CloudStoredDoc {
  id: string;
  title: string;
  mode: 'word' | 'excel';
  userEmail: string;
  updatedAt: string;
  contentHtml?: string;
  wordState?: any;
  excelState?: any;
  fileSizeFormatted?: string;
}

/**
 * Recursively strips `undefined`, functions, symbols, and non-finite numbers
 * so Firestore setDoc/updateDoc never fails with "Unsupported field value: undefined".
 */
export function sanitizeForFirestore<T>(value: T, seen: WeakSet<object> = new WeakSet()): any {
  if (value === undefined) return null;
  if (value === null) return null;

  const t = typeof value;
  if (t === 'string' || t === 'boolean') return value;
  if (t === 'number') return Number.isFinite(value as number) ? value : null;
  if (t === 'bigint') return String(value);
  if (t === 'function' || t === 'symbol') return null;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? new Date().toISOString() : value.toISOString();
  }

  if (value instanceof Set) {
    if (seen.has(value)) return [];
    seen.add(value);
    try {
      return Array.from(value, (item) => (item === undefined ? null : sanitizeForFirestore(item, seen)));
    } finally {
      seen.delete(value);
    }
  }

  if (value instanceof Map) {
    if (seen.has(value)) return {};
    seen.add(value);
    try {
      const mapped: Record<string, any> = {};
      value.forEach((val, key) => {
        if (val !== undefined && typeof val !== 'function' && typeof val !== 'symbol') {
          mapped[String(key)] = sanitizeForFirestore(val, seen);
        }
      });
      return mapped;
    } finally {
      seen.delete(value);
    }
  }

  if (typeof value === 'object') {
    const obj = value as unknown as object;
    if (seen.has(obj)) return null;
    seen.add(obj);

    try {
      if (Array.isArray(obj)) {
        return Array.from(obj, (item) => (item === undefined ? null : sanitizeForFirestore(item, seen)));
      }

      const cleaned: Record<string, any> = {};
      for (const [key, val] of Object.entries(obj)) {
        if (val === undefined || typeof val === 'function' || typeof val === 'symbol') {
          continue;
        }
        const sanitizedVal = sanitizeForFirestore(val, seen);
        if (sanitizedVal !== undefined) {
          cleaned[key] = sanitizedVal;
        }
      }
      return cleaned;
    } finally {
      seen.delete(obj);
    }
  }

  return null;
}

function simpleDocIdHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Ensures a Firestore document ID obeys all Firestore resource ID rules:
 * - No '/' characters, control chars, or empty strings
 * - Not '.' or '..'
 * - Never matches reserved pattern '^__.*__$' (including all-underscore strings)
 * - Safely bounded well under Firestore's 1500-byte UTF-8 limit
 */
export function sanitizeFirestoreDocId(rawDocId: string, fallbackTitle?: string): string {
  let cleaned = String(rawDocId || '')
    .replace(/[\r\n\t\0/\\]+/g, '_')
    .trim();

  const meaningful = cleaned.replace(/^[_.]+|[_.]+$/g, '');

  if (!meaningful || /^_+$/.test(cleaned) || cleaned === '.' || cleaned === '..') {
    const titleSource = String(fallbackTitle || '').trim();
    if (titleSource) {
      const safeFromTitle = titleSource
        .replace(/[^a-zA-Z0-9\u0600-\u06FF_-]+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '');
      if (safeFromTitle && safeFromTitle !== '.' && safeFromTitle !== '..' && !/^__.*__$/.test(safeFromTitle)) {
        cleaned = `doc_${safeFromTitle}`.slice(0, 180);
      } else {
        cleaned = `doc_${simpleDocIdHash(titleSource)}`;
      }
    } else {
      cleaned = `doc_${simpleDocIdHash(rawDocId || 'default_document')}`;
    }
  }

  // Firestore reserves any ID matching __.*__ (including starting & ending with __)
  if (/^__.*__$/.test(cleaned) || cleaned.startsWith('__')) {
    cleaned = `doc_${cleaned.replace(/^_+/, '')}`;
  }

  if (!cleaned || cleaned === '.' || cleaned === '..' || /^_+$/.test(cleaned) || /^__.*__$/.test(cleaned)) {
    cleaned = `doc_${simpleDocIdHash((fallbackTitle || rawDocId || 'default_document') + '_safe')}`;
  }

  if (cleaned.length > 250) {
    const hash = simpleDocIdHash(cleaned);
    cleaned = `${cleaned.slice(0, 220)}_${hash}`;
  }

  return cleaned;
}

const MAX_FIRESTORE_DOC_BYTES = 920_000;

function estimateUtf8ByteLength(value: unknown): number {
  try {
    const json = JSON.stringify(value);
    return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(json).length : json.length * 2;
  } catch {
    return 0;
  }
}

export async function saveDocumentToFirestore(
  docId: string,
  title: string,
  contentHtml: string,
  extraState?: { mode?: 'word' | 'excel'; wordState?: any; excelState?: any; userEmail?: string; isBackground?: boolean }
) {
  const isBackground = Boolean(extraState?.isBackground);
  if (!isCloudSyncAvailable({ force: !isBackground })) {
    return false;
  }

  const safeDocId = sanitizeFirestoreDocId(docId || 'default_document', title);
  const docPath = `documents/${safeDocId}`;
  try {
    await ensureFirestoreNetworkEnabled();
    const docRef = doc(db, 'documents', safeDocId);
    const email = extraState?.userEmail || DEFAULT_CLOUD_USER_EMAIL;
    const mode = extraState?.mode || 'word';

    let compactWordState = extraState?.wordState ?? null;
    if (compactWordState && typeof compactWordState === 'object' && contentHtml) {
      // Avoid storing duplicate contentHtml twice if payload grows large
      const { contentHtml: _dupHtml, ...restWordState } = compactWordState;
      compactWordState = restWordState;
    }

    const payload = sanitizeForFirestore({
      id: safeDocId,
      title: title || 'مستند',
      contentHtml: contentHtml ?? '',
      mode,
      userEmail: email,
      wordState: compactWordState,
      excelState: extraState?.excelState ?? null,
      updatedAt: new Date().toISOString(),
    });

    if (estimateUtf8ByteLength(payload) > MAX_FIRESTORE_DOC_BYTES) {
      console.warn(`Firestore skipped oversized document (${docPath}); kept safely in local storage.`);
      return false;
    }

    await setDoc(docRef, payload, { merge: true });
    clearBackendBackoff();
    connectionValidated = true;
    return true;
  } catch (error) {
    if (isOfflineOrNetworkError(error)) {
      markBackendUnavailable();
    }
    handleFirestoreError(error, OperationType.WRITE, docPath);
    return false;
  }
}

export async function loadDocumentFromFirestore(docId: string): Promise<CloudStoredDoc | null> {
  const raw = (docId || '').trim();
  if (!raw) return null;
  if (!isCloudSyncAvailable({ force: true })) {
    return null;
  }
  const safeDocId = sanitizeFirestoreDocId(raw, raw);
  const docPath = `documents/${safeDocId}`;
  try {
    await ensureFirestoreNetworkEnabled();
    const docRef = doc(db, 'documents', safeDocId);
    const snap = await getDoc(docRef);
    clearBackendBackoff();
    if (snap.exists()) {
      return snap.data() as CloudStoredDoc;
    }
    return null;
  } catch (error) {
    if (isOfflineOrNetworkError(error)) {
      markBackendUnavailable();
    }
    handleFirestoreError(error, OperationType.GET, docPath);
    return null;
  }
}

export async function fetchAllCloudDocuments(): Promise<CloudStoredDoc[]> {
  if (!isCloudSyncAvailable({ force: true })) {
    return [];
  }
  try {
    await ensureFirestoreNetworkEnabled();
    const colRef = collection(db, 'documents');
    const snap = await getDocs(colRef);
    clearBackendBackoff();
    const docs: CloudStoredDoc[] = [];
    snap.forEach((d) => {
      docs.push(d.data() as CloudStoredDoc);
    });
    return docs.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  } catch (error) {
    if (isOfflineOrNetworkError(error)) {
      markBackendUnavailable();
    }
    handleFirestoreError(error, OperationType.LIST, 'documents');
    return [];
  }
}

export async function deleteCloudDocumentFromFirestore(docId: string): Promise<boolean> {
  const raw = (docId || '').trim();
  if (!raw) return false;
  if (!isCloudSyncAvailable({ force: true })) {
    return false;
  }
  const safeDocId = sanitizeFirestoreDocId(raw, raw);
  const docPath = `documents/${safeDocId}`;
  try {
    await ensureFirestoreNetworkEnabled();
    const docRef = doc(db, 'documents', safeDocId);
    await deleteDoc(docRef);
    clearBackendBackoff();
    return true;
  } catch (error) {
    if (isOfflineOrNetworkError(error)) {
      markBackendUnavailable();
    }
    handleFirestoreError(error, OperationType.DELETE, docPath);
    return false;
  }
}

export async function renameCloudDocumentInFirestore(docId: string, newTitle: string): Promise<boolean> {
  const raw = (docId || '').trim();
  if (!raw) return false;
  if (!isCloudSyncAvailable({ force: true })) {
    return false;
  }
  const safeDocId = sanitizeFirestoreDocId(raw, newTitle || raw);
  const docPath = `documents/${safeDocId}`;
  try {
    await ensureFirestoreNetworkEnabled();
    const docRef = doc(db, 'documents', safeDocId);
    await setDoc(
      docRef,
      sanitizeForFirestore({ title: newTitle || 'مستند', updatedAt: new Date().toISOString() }),
      { merge: true }
    );
    clearBackendBackoff();
    return true;
  } catch (error) {
    if (isOfflineOrNetworkError(error)) {
      markBackendUnavailable();
    }
    handleFirestoreError(error, OperationType.UPDATE, docPath);
    return false;
  }
}
