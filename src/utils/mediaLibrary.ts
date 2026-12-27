import type { AvatarLibraryItem, CustomAvatarConfig, MediaLibraryItem } from '../types';

const DB_NAME = 'neha_ai_media_db_v1';
const DB_VERSION = 2;
const STORE_MEDIA = 'media_items';
const STORE_AVATAR = 'custom_avatar';
const STORE_AVATAR_LIB = 'avatar_library';
const AVATAR_KEY = 'active_avatar';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_MEDIA)) {
        db.createObjectStore(STORE_MEDIA, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_AVATAR)) {
        db.createObjectStore(STORE_AVATAR);
      }
      if (!db.objectStoreNames.contains(STORE_AVATAR_LIB)) {
        db.createObjectStore(STORE_AVATAR_LIB, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open media database'));
  });
}

export async function listMediaItems(): Promise<MediaLibraryItem[]> {
  try {
    const db = await openDb();
    return await new Promise<MediaLibraryItem[]>((resolve) => {
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const store = tx.objectStore(STORE_MEDIA);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result || []) as MediaLibraryItem[];
        items.sort((a, b) => b.createdAt - a.createdAt);
        resolve(items);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function saveMediaItem(item: MediaLibraryItem): Promise<boolean> {
  try {
    const db = await openDb();
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(STORE_MEDIA, 'readwrite');
      tx.objectStore(STORE_MEDIA).put(item);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export async function deleteMediaItem(id: string): Promise<boolean> {
  try {
    const db = await openDb();
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(STORE_MEDIA, 'readwrite');
      tx.objectStore(STORE_MEDIA).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export async function renameMediaItem(id: string, title: string): Promise<boolean> {
  try {
    const db = await openDb();
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(STORE_MEDIA, 'readwrite');
      const store = tx.objectStore(STORE_MEDIA);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const existing = getReq.result as MediaLibraryItem | undefined;
        if (!existing) {
          resolve(false);
          return;
        }
        store.put({ ...existing, title });
      };
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export async function clearMediaLibrary(): Promise<boolean> {
  try {
    const db = await openDb();
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(STORE_MEDIA, 'readwrite');
      tx.objectStore(STORE_MEDIA).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export async function listAvatarLibraryItems(): Promise<AvatarLibraryItem[]> {
  try {
    const db = await openDb();
    return await new Promise<AvatarLibraryItem[]>((resolve) => {
      const tx = db.transaction(STORE_AVATAR_LIB, 'readonly');
      const req = tx.objectStore(STORE_AVATAR_LIB).getAll();
      req.onsuccess = () => {
        const items = (req.result || []) as AvatarLibraryItem[];
        items.sort((a, b) => b.createdAt - a.createdAt);
        resolve(items);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function saveAvatarLibraryItem(item: AvatarLibraryItem): Promise<boolean> {
  try {
    const db = await openDb();
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(STORE_AVATAR_LIB, 'readwrite');
      tx.objectStore(STORE_AVATAR_LIB).put(item);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export async function deleteAvatarLibraryItem(id: string): Promise<boolean> {
  try {
    const db = await openDb();
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(STORE_AVATAR_LIB, 'readwrite');
      tx.objectStore(STORE_AVATAR_LIB).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export async function loadCustomAvatar(): Promise<CustomAvatarConfig> {
  try {
    const db = await openDb();
    return await new Promise<CustomAvatarConfig>((resolve) => {
      const tx = db.transaction(STORE_AVATAR, 'readonly');
      const req = tx.objectStore(STORE_AVATAR).get(AVATAR_KEY);
      req.onsuccess = () => {
        const val = req.result as CustomAvatarConfig | undefined;
        if (!val || val.kind === 'default') {
          resolve({ kind: 'default' });
          return;
        }
        if (val.blob instanceof Blob) {
          resolve({
            ...val,
            dataUrl: URL.createObjectURL(val.blob),
          });
          return;
        }
        resolve(val.dataUrl ? val : { kind: 'default' });
      };
      req.onerror = () => resolve({ kind: 'default' });
    });
  } catch {
    return { kind: 'default' };
  }
}

export async function saveCustomAvatar(config: CustomAvatarConfig): Promise<boolean> {
  try {
    const db = await openDb();
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(STORE_AVATAR, 'readwrite');
      const store = tx.objectStore(STORE_AVATAR);
      if (config.kind === 'default' || (!config.blob && !config.dataUrl)) {
        store.delete(AVATAR_KEY);
      } else {
        // Persist blob directly without ephemeral blob: URL strings
        const toStore: CustomAvatarConfig = config.blob
          ? {
              kind: config.kind,
              id: config.id,
              blob: config.blob,
              mimeType: config.mimeType,
              name: config.name,
              sizeBytes: config.sizeBytes,
              updatedAt: config.updatedAt || Date.now(),
            }
          : config;
        store.put(toStore, AVATAR_KEY);
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function shareDataUrl(
  dataUrl: string,
  title: string,
  mimeType: string
): Promise<'shared' | 'downloaded' | 'failed'> {
  try {
    if (navigator.share && dataUrl.startsWith('data:')) {
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const ext = mimeType.split('/')[1]?.split(';')[0] || 'png';
      const file = new File([blob], `${title.replace(/[^a-zA-Z0-9_-]/g, '_') || 'neha-media'}.${ext}`, {
        type: mimeType || blob.type,
      });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title, files: [file] });
        return 'shared';
      }
    }
    downloadDataUrl(dataUrl, `${title.replace(/[^a-zA-Z0-9_-]/g, '_') || 'neha-media'}`);
    return 'downloaded';
  } catch {
    return 'failed';
  }
}
