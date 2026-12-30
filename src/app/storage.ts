import type { Save } from '../sim/serialize.ts';
import type { SlotInfo } from '../ui/savesPanel.ts';

/** Saved worlds in IndexedDB: they are too large for localStorage. */
interface Record_ extends SlotInfo {
  save: Save;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('letopis', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('worlds', { keyPath: 'key' });
      r.result.createObjectStore('info', { keyPath: 'key' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (worlds: IDBObjectStore, info: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(['worlds', 'info'], mode);
      const request = work(tx.objectStore('worlds'), tx.objectStore('info'));
      tx.oncomplete = () => resolve(request ? request.result : undefined);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function putWorld(info: SlotInfo, save: Save): Promise<void> {
  await run('readwrite', (worlds, infos) => {
    worlds.put({ ...info, save } satisfies Record_);
    infos.put(info);
  });
}

export async function getWorld(key: string): Promise<Save | null> {
  const r = (await run('readonly', (worlds) => worlds.get(key))) as Record_ | undefined;
  return r?.save ?? null;
}

export async function removeWorld(key: string): Promise<void> {
  await run('readwrite', (worlds, infos) => {
    worlds.delete(key);
    infos.delete(key);
  });
}

export async function listWorlds(): Promise<SlotInfo[]> {
  const all = ((await run('readonly', (_, infos) => infos.getAll())) ?? []) as SlotInfo[];
  return all.sort((a, b) => b.savedAt - a.savedAt);
}
