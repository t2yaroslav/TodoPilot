// Only invalidation metadata crosses tabs; records always come from the API.
export const REFRESH_CHANNEL = 'todopilot-data-v1';
export const REFRESH_STORAGE_KEY = 'todopilot-data-invalidation';
export const LOCAL_SAVE_EVENT = 'todopilot-saved';
export interface Invalidation { accountId: string; id: string }
let accountId: string | null = null;
export const setRefreshAccount = (id: string | null) => { accountId = id; };
export function announceSave() {
  if (!accountId) return;
  const message: Invalidation = { accountId, id: `${Date.now()}-${Math.random()}` };
  window.dispatchEvent(new CustomEvent(LOCAL_SAVE_EVENT, { detail: message }));
}

const readers = new Set<() => Promise<unknown>>();
export function registerRefresh(reader: () => Promise<unknown>) {
  readers.add(reader);
  return () => { readers.delete(reader); };
}
export async function refreshReaders() {
  // One rejected read must not discard successful independent reads.
  await Promise.allSettled([...readers].map(reader => reader()));
}
