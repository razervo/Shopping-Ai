// Client-side receipt image compression, SHA-256 duplicate hashing, and IndexedDB local cache

const DB_NAME = 'shopping_hisab_cache_v1';
const STORE_RECEIPTS = 'receipt_images';
const DRAFT_KEY_PREFIX = 'shopping_hisab_draft_';

function openCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_RECEIPTS)) {
        db.createObjectStore(STORE_RECEIPTS);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveLocalReceiptImage(receiptId: string, dataUrl: string): Promise<void> {
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_RECEIPTS, 'readwrite');
      tx.objectStore(STORE_RECEIPTS).put(dataUrl, receiptId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('Could not cache receipt image locally:', err);
  }
}

export async function getLocalReceiptImage(receiptId: string): Promise<string | null> {
  try {
    const db = await openCacheDb();
    return await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(STORE_RECEIPTS, 'readonly');
      const req = tx.objectStore(STORE_RECEIPTS).get(receiptId);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function computeFileHash(file: Blob): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function compressReceiptImage(
  file: File,
  maxWidth = 1400,
  quality = 0.82,
): Promise<{ dataUrl: string; base64: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' }> {
  const supported = ['image/jpeg', 'image/png', 'image/webp'];
  if (!supported.includes(file.type)) {
    throw new Error('Please upload a JPG, PNG, or WebP receipt image.');
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('Image is too large. Please select an image smaller than 12 MB.');
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Image appears corrupted.'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Image processing failed.'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const base64 = dataUrl.split(',')[1] || '';
        resolve({ dataUrl, base64, mimeType: 'image/jpeg' });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function saveLocalDraft<T>(key: string, value: T): void {
  try {
    localStorage.setItem(`${DRAFT_KEY_PREFIX}${key}`, JSON.stringify(value));
  } catch {
    // Ignore storage quota issues gracefully
  }
}

export function loadLocalDraft<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(`${DRAFT_KEY_PREFIX}${key}`);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function deleteLocalReceiptImage(receiptId: string): Promise<void> {
  if (!receiptId) return;
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_RECEIPTS, 'readwrite');
      tx.objectStore(STORE_RECEIPTS).delete(receiptId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore local cache cleanup errors
  }
}

export function clearLocalDraft(key: string): void {
  try {
    localStorage.removeItem(`${DRAFT_KEY_PREFIX}${key}`);
  } catch {
    // Ignore
  }
}

export function clearAllLocalDrafts(): void {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(DRAFT_KEY_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // Ignore
  }
}
