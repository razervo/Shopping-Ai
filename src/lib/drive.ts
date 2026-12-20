import { GoogleAuthProvider, signInWithPopup, type User } from 'firebase/auth';
import { auth } from './firebase';

export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'];
const DRIVE_FOLDER_NAME = 'Shopping Hisab';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';

// Strictly in-memory OAuth access token cache — never persisted in localStorage, sessionStorage, or DB.
let cachedDriveToken: string | null = null;
let cachedDriveEmail: string | null = null;
let tokenSetAtMs = 0;

export class DriveAuthError extends Error {
  code: 'DRIVE_DISCONNECTED' | 'DRIVE_AUTH_EXPIRED';
  constructor(code: 'DRIVE_DISCONNECTED' | 'DRIVE_AUTH_EXPIRED', message: string) {
    super(message);
    this.code = code;
  }
}

export function clearDriveToken(): void {
  cachedDriveToken = null;
  cachedDriveEmail = null;
  tokenSetAtMs = 0;
}

export function getCachedDriveToken(): string | null {
  if (!cachedDriveToken) return null;
  // Google OAuth access tokens typically expire after 1 hour; treat >55 min as expired
  if (Date.now() - tokenSetAtMs > 55 * 60 * 1000) {
    return null;
  }
  return cachedDriveToken;
}

export function getCachedDriveEmail(): string | null {
  return cachedDriveEmail;
}

export function setDriveTokenFromCredential(token: string | null, email?: string | null): void {
  if (token) {
    cachedDriveToken = token;
    cachedDriveEmail = email || cachedDriveEmail;
    tokenSetAtMs = Date.now();
  }
}

/**
 * Initiates Google OAuth consent strictly for drive.file on the user's own Google Drive.
 * Reuses the already-initialized Firebase app/auth instance.
 */
export async function connectGoogleDrive(): Promise<{
  user: User;
  accessToken: string;
  email: string;
}> {
  const provider = new GoogleAuthProvider();
  for (const scope of DRIVE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({ prompt: 'consent select_account' });

  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;
  if (!accessToken) {
    throw new Error('Google Drive permission was not granted. Please try connecting again.');
  }

  cachedDriveToken = accessToken;
  cachedDriveEmail = result.user.email || '';
  tokenSetAtMs = Date.now();

  return {
    user: result.user,
    accessToken,
    email: cachedDriveEmail,
  };
}

function handleDriveResponseStatus(res: Response): void {
  if (res.status === 401 || res.status === 403) {
    clearDriveToken();
    throw new DriveAuthError(
      'DRIVE_AUTH_EXPIRED',
      'Your Google Drive connection expired. Please reconnect Google Drive in Profile.',
    );
  }
}

/**
 * Finds an existing non-trashed "Shopping Hisab" folder owned by the user,
 * or creates a new private folder inside the user's own Drive.
 */
export async function ensureShoppingHisabFolder(
  accessToken: string,
  knownFolderId?: string,
): Promise<string> {
  if (knownFolderId) {
    const check = await fetch(
      `${DRIVE_API}/files/${encodeURIComponent(knownFolderId)}?fields=id,name,trashed,mimeType`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (check.status === 401 || check.status === 403) handleDriveResponseStatus(check);
    if (check.ok) {
      const meta = (await check.json()) as { id?: string; trashed?: boolean; mimeType?: string };
      if (meta.id && !meta.trashed && meta.mimeType === 'application/vnd.google-apps.folder') {
        return meta.id;
      }
    }
  }

  const q = encodeURIComponent(
    `name='${DRIVE_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`,
  );
  const searchRes = await fetch(`${DRIVE_API}/files?q=${q}&fields=files(id,name)&pageSize=5`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  handleDriveResponseStatus(searchRes);
  if (searchRes.ok) {
    const data = (await searchRes.json()) as { files?: Array<{ id: string }> };
    if (data.files && data.files.length > 0) {
      return data.files[0].id;
    }
  }

  const createRes = await fetch(`${DRIVE_API}/files?fields=id,name`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  handleDriveResponseStatus(createRes);
  if (!createRes.ok) {
    throw new Error('Could not create the Shopping Hisab folder in your Google Drive.');
  }
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

/**
 * Prevents duplicate uploads to Drive during retries by matching SHA-256 content hash
 * stored in private appProperties.
 */
export async function findExistingReceiptInDrive(
  accessToken: string,
  folderId: string,
  sha256Hash: string,
): Promise<{ id: string; webViewLink?: string } | null> {
  if (!sha256Hash) return null;
  const safeHash = sha256Hash.replace(/[^a-fA-F0-9]/g, '');
  if (!safeHash) return null;

  const q = encodeURIComponent(
    `'${folderId}' in parents and trashed=false and appProperties has { key='hisabHash' and value='${safeHash}' }`,
  );
  const res = await fetch(
    `${DRIVE_API}/files?q=${q}&fields=files(id,name,webViewLink)&pageSize=1`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  handleDriveResponseStatus(res);
  if (!res.ok) return null;
  const data = (await res.json()) as { files?: Array<{ id: string; webViewLink?: string }> };
  return data.files?.[0] || null;
}

export async function uploadReceiptToDrive(params: {
  accessToken: string;
  folderId: string;
  blob: Blob;
  fileName: string;
  mimeType: string;
  sha256Hash: string;
}): Promise<{ fileId: string; webViewLink: string; deduplicated: boolean }> {
  const { accessToken, folderId, blob, fileName, mimeType, sha256Hash } = params;

  const existing = await findExistingReceiptInDrive(accessToken, folderId, sha256Hash);
  if (existing) {
    return {
      fileId: existing.id,
      webViewLink: existing.webViewLink || `https://drive.google.com/file/d/${existing.id}/view`,
      deduplicated: true,
    };
  }

  const metadata = {
    name: fileName.slice(0, 120) || 'receipt.jpg',
    parents: [folderId],
    mimeType,
    appProperties: {
      hisabHash: sha256Hash.replace(/[^a-fA-F0-9]/g, '').slice(0, 64),
      source: 'shopping-hisab',
    },
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', blob, metadata.name);

  const res = await fetch(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,webViewLink`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
    },
  );
  handleDriveResponseStatus(res);
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google Drive upload failed (${res.status}). ${errText.slice(0, 120)}`);
  }

  const data = (await res.json()) as { id: string; webViewLink?: string };
  return {
    fileId: data.id,
    webViewLink: data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`,
    deduplicated: false,
  };
}

export async function fetchDriveReceiptObjectUrl(
  accessToken: string,
  fileId: string,
): Promise<string> {
  const res = await fetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  handleDriveResponseStatus(res);
  if (!res.ok) {
    throw new Error('Could not download this receipt from your Google Drive.');
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function deleteDriveReceiptFile(
  accessToken: string,
  fileId: string,
): Promise<void> {
  const res = await fetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  handleDriveResponseStatus(res);
  if (!res.ok && res.status !== 404) {
    throw new Error('Could not delete file from Google Drive.');
  }
}

export const DRIVE_WORKSPACE_FILE_NAME = 'shopping-hisab-data.json';

export async function findWorkspaceFileInDrive(
  accessToken: string,
  folderId: string,
): Promise<{ id: string; modifiedTime?: string } | null> {
  const q = encodeURIComponent(
    `'${folderId}' in parents and name='${DRIVE_WORKSPACE_FILE_NAME}' and trashed=false`,
  );
  const res = await fetch(
    `${DRIVE_API}/files?q=${q}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&pageSize=2`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  handleDriveResponseStatus(res);
  if (!res.ok) return null;
  const data = (await res.json()) as { files?: Array<{ id: string; modifiedTime?: string }> };
  return data.files?.[0] || null;
}

export async function loadWorkspaceSnapshotFromDrive<T = unknown>(
  accessToken: string,
  folderId: string,
): Promise<{ fileId: string; snapshot: T } | null> {
  const file = await findWorkspaceFileInDrive(accessToken, folderId);
  if (!file) return null;

  const res = await fetch(`${DRIVE_API}/files/${encodeURIComponent(file.id)}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  handleDriveResponseStatus(res);
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error('Could not read your backup file from Google Drive.');
  }
  const text = await res.text();
  if (!text.trim()) return null;
  const snapshot = JSON.parse(text) as T;
  return { fileId: file.id, snapshot };
}

export async function saveWorkspaceSnapshotToDrive(params: {
  accessToken: string;
  folderId: string;
  snapshot: unknown;
  knownFileId?: string;
}): Promise<{ fileId: string; syncedAtMs: number }> {
  const { accessToken, folderId, snapshot, knownFileId } = params;
  const jsonBody = JSON.stringify(snapshot);

  let targetFileId = knownFileId;
  if (!targetFileId) {
    const found = await findWorkspaceFileInDrive(accessToken, folderId);
    targetFileId = found?.id;
  }

  if (targetFileId) {
    const patchRes = await fetch(
      `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(targetFileId)}?uploadType=media&fields=id,modifiedTime`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: jsonBody,
      },
    );
    if (patchRes.status === 401 || patchRes.status === 403) handleDriveResponseStatus(patchRes);
    if (patchRes.ok) {
      const updated = (await patchRes.json()) as { id: string };
      return { fileId: updated.id, syncedAtMs: Date.now() };
    }
    if (patchRes.status !== 404) {
      const errText = await patchRes.text().catch(() => '');
      throw new Error(`Drive backup update failed (${patchRes.status}). ${errText.slice(0, 120)}`);
    }
  }

  const metadata = {
    name: DRIVE_WORKSPACE_FILE_NAME,
    parents: [folderId],
    mimeType: 'application/json',
    appProperties: {
      source: 'shopping-hisab',
      kind: 'workspace-backup',
    },
  };
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', new Blob([jsonBody], { type: 'application/json' }), DRIVE_WORKSPACE_FILE_NAME);

  const createRes = await fetch(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,modifiedTime`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
    },
  );
  handleDriveResponseStatus(createRes);
  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => '');
    throw new Error(`Drive backup creation failed (${createRes.status}). ${errText.slice(0, 120)}`);
  }
  const created = (await createRes.json()) as { id: string };
  return { fileId: created.id, syncedAtMs: Date.now() };
}

