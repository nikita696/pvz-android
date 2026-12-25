import {
  AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync, CryptoDigestAlgorithm, digestStringAsync,
} from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import { readState } from '../api';
import type { AppState } from '../domain/types';

const name = 'pvz.snapshot.v1';
const file = () => new File(Paths.document, name);

async function sessionKey(token: string) {
  const digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256, name + ':' + token);
  return AESEncryptionKey.import(digest, 'hex');
}

export async function saveSnapshot(token: string, state: AppState) {
  const bytes = new TextEncoder().encode(JSON.stringify({ state, asOf: Date.now() }));
  const sealed = await aesEncryptAsync(bytes, await sessionKey(token));
  const data = await sealed.combined('base64');
  if (Platform.OS === 'web') {
    localStorage.setItem(name, data);
  } else {
    const target = file();
    if (!target.exists) target.create();
    target.write(data);
  }
}

// The snapshot is a local read-only view. Never upload it to the server.
export async function loadSnapshot(token: string) {
  try {
    const data = Platform.OS === 'web' ? localStorage.getItem(name) : await file().text();
    if (!data) return;
    const bytes = await aesDecryptAsync(AESSealedData.fromCombined(data), await sessionKey(token));
    const { state, asOf } = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof asOf === 'number' && Number.isFinite(asOf)) return { state: readState(state), asOf };
  } catch {
    // Missing, unreadable, corrupt or from a different session.
    return;
  }
}

export function clearSnapshot() {
  if (Platform.OS === 'web') localStorage.removeItem(name);
  else if (file().exists) file().delete();
}
