import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { AppError } from './core/errors.js';
import { parseSaved, serializeAnalysis, type SaveInput, type SavedAnalysis } from './core/save.js';
import type { Services } from './firebase.js';

export interface HistoryItem {
  id: string;
  createdAtMs: number | null;
  analysis: SavedAnalysis;
}

function uidOf(s: Services): string {
  const uid = s.auth.currentUser?.uid;
  if (!uid) throw new AppError('unknown', 'Not signed in, so nothing can be saved.');
  return uid;
}

const col = (s: Services, uid: string) => collection(s.db, 'users', uid, 'analyses');

const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T | 'timeout'> =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => resolve('timeout'), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });

export type SaveOutcome = { status: 'saved'; id: string } | { status: 'unconfirmed'; id: string | null };

/**
 * Saves structured results only. The page images never reach this function: `serializeAnalysis`
 * takes extractions, not files. If the server does not confirm within ten seconds (usually because
 * the device is offline) the write may still complete later, and the outcome says so.
 */
export async function saveAnalysis(s: Services, input: SaveInput): Promise<SaveOutcome> {
  const uid = uidOf(s);
  const data = { ...serializeAnalysis(input), createdAt: serverTimestamp() };
  const pending = addDoc(col(s, uid), data);
  const r = await withTimeout(pending, 10_000);
  if (r === 'timeout') {
    pending.catch(() => undefined);
    return { status: 'unconfirmed', id: null };
  }
  return { status: 'saved', id: r.id };
}

export async function listAnalyses(s: Services, max = 20): Promise<HistoryItem[]> {
  const uid = uidOf(s);
  const snap = await getDocs(query(col(s, uid), orderBy('createdAt', 'desc'), limit(max)));
  const out: HistoryItem[] = [];
  snap.forEach((d) => {
    const analysis = parseSaved(d.data());
    if (!analysis) return;
    const ts = d.data().createdAt;
    out.push({ id: d.id, createdAtMs: ts instanceof Timestamp ? ts.toMillis() : null, analysis });
  });
  return out;
}

export async function deleteAnalysis(s: Services, id: string): Promise<void> {
  await deleteDoc(doc(s.db, 'users', uidOf(s), 'analyses', id));
}

/** Deletes everything this account has saved, in batches of up to 400. */
export async function deleteAllAnalyses(s: Services): Promise<number> {
  const uid = uidOf(s);
  let total = 0;
  for (;;) {
    const snap = await getDocs(query(col(s, uid), limit(400)));
    if (snap.empty) return total;
    const batch = writeBatch(s.db);
    snap.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    total += snap.size;
  }
}
