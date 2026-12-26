import {
  AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync, CryptoDigestAlgorithm, digestStringAsync,
} from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import type { Operation } from '../domain/offline';
import { readState } from '../api';
import type { AppState } from '../domain/types';

const name = 'pvz.snapshot.v1';
let lastCopy: string | null = null;
const file = () => new File(Paths.document, name);

async function sessionKey(token: string) {
  const digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256, name + ':' + token);
  return AESEncryptionKey.import(digest, 'hex');
}

export async function saveSnapshot(token: string, state: AppState, pending: Operation[] = []) {
  const bytes = new TextEncoder().encode(JSON.stringify({ state, pending, asOf: Date.now() }));
  const sealed = await aesEncryptAsync(bytes, await sessionKey(token));
  const data = await sealed.combined('base64');
  if (Platform.OS === 'web') {
    if (lastCopy !== localStorage.getItem(name)) {
      throw new Error('Данные изменились в другой вкладке. Перезагрузите страницу.');
    }
    localStorage.setItem(name, data);
    lastCopy = data;
  } else {
    const tmp = new File(Paths.document, name + '.tmp');
    tmp.create({ overwrite: true });
    tmp.write(data);
    await tmp.move(file(), { overwrite: true });
  }
}

// Sync only individual operations. Never upload a local snapshot.
export async function loadSnapshot(token: string) {
  try {
    const data = Platform.OS === 'web' ? localStorage.getItem(name) : await file().text();
    lastCopy = data;
    if (!data) return;
    const bytes = await aesDecryptAsync(AESSealedData.fromCombined(data), await sessionKey(token));
    const { state, asOf, pending = [] } = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof asOf === 'number' && Number.isFinite(asOf)) return { state: readState(state), asOf, pending: pending as Operation[] };
  } catch {
    // Missing, unreadable, corrupt or from a different session.
    return;
  }
}

export function clearSnapshot() {
  lastCopy = null;
  if (Platform.OS === 'web') localStorage.removeItem(name);
  else if (file().exists) file().delete();
}
