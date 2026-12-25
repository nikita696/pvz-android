import { useNetworkState } from 'expo-network';
import { useEffect, useRef, useState } from 'react';
import { AppState as Lifecycle } from 'react-native';

import { ApiRequestError, claimInvite, fetchState, sendAction } from '../api';
import { isoDateFromLocalDate } from '../domain/calculations';
import type { ApiAction, AppState } from '../domain/types';
import { clearSessionToken, getStoredSessionToken, saveSessionToken } from '../sessionToken';

type Session =
  | { status: 'loading' | 'invite' | 'unavailable' }
  | { status: 'ready'; token: string; state: AppState };

export type Mutate = (action: ApiAction) => Promise<boolean>;

export function useWorkspace() {
  const network = useNetworkState();
  const offline = network.isConnected === false || network.isInternetReachable === false;
  const [session, setSession] = useState<Session>({ status: 'loading' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const locked = useRef(false);

  // GET and POST both return complete snapshots. Serialize them so a slow
  // refresh cannot overwrite a newer write, even on same-frame taps.
  async function request(task: () => Promise<Session>, mode: 'read' | 'write' | 'invite') {
    if (locked.current) return false;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      const next = await task();
      setSession(next);
      setNeedsRefresh(false);
      return true;
    } catch (reason) {
      if (mode !== 'invite' && reason instanceof ApiRequestError && reason.status === 401) {
        setSession({ status: 'invite' });
        setNeedsRefresh(false);
        await clearSessionToken().catch(() => setError('Не удалось очистить старый сеанс.'));
      } else {
        const message = reason instanceof Error ? reason.message : 'Произошла ошибка соединения.';
        if (mode === 'read' && session.status !== 'ready') {
          setSession({ status: 'unavailable' });
        }
        // A connection may drop after a POST has committed. Never replay it.
        const uncertain = mode === 'write' &&
          (!(reason instanceof ApiRequestError) || !reason.status || reason.status >= 500);
        if (uncertain || (mode === 'read' && session.status === 'ready')) setNeedsRefresh(true);
        setError(uncertain ? 'Нет подтверждения. Обновите данные и проверьте запись перед повтором.' : message);
      }
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  function refresh() {
    return request(async () => {
      const token = session.status === 'ready' ? session.token : await getStoredSessionToken();
      if (!token) return { status: 'invite' };
      return { status: 'ready', token, state: await fetchState(token) };
    }, 'read');
  }

  useEffect(() => { void refresh(); }, []);

  async function connect(code: string) {
    if (!code.trim()) {
      setError('Введите код команды.');
      return;
    }
    await request(async () => {
      const { token, state } = await claimInvite(code.trim());
      try {
        await saveSessionToken(token);
      } catch {
        throw new Error('Не удалось сохранить подключение на устройстве.');
      }
      return { status: 'ready', token, state };
    }, 'invite');
  }

  const mutate: Mutate = async action => {
    if (session.status !== 'ready' || needsRefresh) return false;
    if (offline) {
      setError('Нет сети. Изменения не отправлены.');
      return false;
    }
    return request(async () => ({
      ...session,
      state: await sendAction(session.token, action),
    }), 'write');
  };

  return {
    session, busy, offline, error, needsRefresh, connect, refresh, mutate,
    clearError: () => { if (!needsRefresh) setError(''); },
  };
}

export function useToday() {
  const [today, setToday] = useState(() => isoDateFromLocalDate());
  useEffect(() => {
    const update = () => setToday(isoDateFromLocalDate());
    const timer = setInterval(update, 60_000);
    const subscription = Lifecycle.addEventListener('change', update);
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, []);
  return today;
}
