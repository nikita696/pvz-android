import { randomUUID } from 'expo-crypto';
import { useNetworkState } from 'expo-network';
import { useEffect, useRef, useState } from 'react';
import { AppState as Lifecycle } from 'react-native';

import { ApiRequestError, claimInvite, fetchState, sendAction } from '../api';
import { isoDateFromLocalDate } from '../domain/calculations';
import { canQueue, operation, preview, type Operation } from '../domain/offline';
import type { ApiAction, AppState } from '../domain/types';
import { clearSessionToken, getStoredSessionToken, saveSessionToken } from '../sessionToken';
import { clearSnapshot, loadSnapshot, saveSnapshot } from './snapshot';

type Ready = { status: 'ready'; token: string; state: AppState; pending: Operation[]; cached?: boolean };
type Session = { status: 'loading' | 'invite' | 'unavailable' } | Ready;
export type Mutate = (action: ApiAction) => Promise<boolean>;

const unavailable = (reason: unknown) => reason instanceof ApiRequestError &&
  (!reason.status || reason.status >= 500 || reason.status === 429);
const storageError = 'Не удалось записать изменения на устройстве. Проверьте свободное место и обновите страницу.';

export function useWorkspace() {
  const network = useNetworkState();
  const offline = network.isConnected === false || network.isInternetReachable === false;
  const [session, setSession] = useState<Session>({ status: 'loading' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [conflict, setConflict] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const locked = useRef(false);
  const pending = session.status === 'ready' ? session.pending.length : 0;
  const cached = session.status === 'ready' && !!session.cached;

  async function run(task: () => Promise<void>, legacyWrite = false) {
    if (locked.current) return false;
    locked.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await task();
      setNeedsRefresh(false);
      return true;
    } catch (reason) {
      if (reason instanceof ApiRequestError && reason.status === 401 && reason.code === 'UNAUTHORIZED') {
        try { clearSnapshot(); } catch { /* storage unavailable */ }
        setSession({ status: 'invite' });
        setConflict(false);
        setNeedsRefresh(false);
        await clearSessionToken().catch(() => setError('Не удалось очистить старый сеанс.'));
      } else {
        if (session.status === 'loading') setSession({ status: 'unavailable' });
        const uncertain = legacyWrite && (!(reason instanceof ApiRequestError) || unavailable(reason));
        if (uncertain) setNeedsRefresh(true);
        setError(uncertain ? 'Нет подтверждения. Обновите данные и проверьте запись перед повтором.'
          : reason instanceof Error ? reason.message : 'Ошибка соединения.');
      }
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  // Persist the visible state and outbox in one encrypted record. A crash
  // between server commit and local acknowledgement reuses the same UUID.
  async function persist(next: Ready, required: boolean) {
    try {
      await saveSnapshot(next.token, next.state, next.pending);
    } catch {
      if (required) throw new Error(storageError);
    }
    setSession(next);
  }

  async function flush(local: Ready, notify: boolean) {
    let current = local;
    while (current.pending.length) {
      const [op, ...rest] = current.pending;
      let server: AppState;
      try {
        server = await sendAction(current.token, op);
      } catch (reason) {
        if (unavailable(reason)) return;
        if (reason instanceof ApiRequestError && reason.status === 401 && reason.code === 'UNAUTHORIZED') throw reason;
        if (reason instanceof ApiRequestError && (reason.status === 409 || reason.status === 400)) {
          setConflict(true);
        } else {
          setError('Сервер не подтвердил сохранение. Повторим синхронизацию.');
        }
        return;
      }
      current = { ...current, state: rest.reduce((s, change) => preview(s, change), server), pending: rest, cached: false };
      await persist(current, true);
    }
    setConflict(false);
    if (notify) setNotice('Синхронизация завершена. Изменения сохранены на сервере.');
  }

  function refresh(skipFirst = false) {
    return run(async () => {
      const token = session.status === 'ready' ? session.token : await getStoredSessionToken();
      if (!token) return setSession({ status: 'invite' });
      const copy = session.status === 'ready' ? session : await loadSnapshot(token);
      const saved: Ready | undefined = copy && { status: 'ready', token, state: copy.state, pending: copy.pending, cached: true };
      if (saved && session.status !== 'ready') setSession(saved);
      let server: AppState;
      try {
        server = await fetchState(token);
      } catch (reason) {
        if (!saved || !unavailable(reason)) throw reason;
        setSession(saved);
        if (skipFirst) setError('Нет связи. Изменение осталось на устройстве.');
        return;
      }
      const queue = saved?.pending.slice(skipFirst ? 1 : 0) ?? [];
      const next: Ready = { status: 'ready', token, state: queue.reduce((s, op) => preview(s, op), server), pending: queue };
      await persist(next, !!saved?.pending.length);
      setConflict(false);
      if (queue.length) await flush(next, true);
    });
  }

  useEffect(() => { void refresh(); }, []);
  const wasOffline = useRef(offline);
  useEffect(() => {
    if (wasOffline.current && !offline && session.status !== 'invite' && !conflict) void refresh();
    wasOffline.current = offline;
  }, [offline]);
  useEffect(() => {
    if (busy || offline || conflict || !(pending || cached)) return;
    const timer = setTimeout(() => { void refresh(); }, 15_000);
    const subscription = Lifecycle.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => { clearTimeout(timer); subscription.remove(); };
  }, [busy, offline, conflict, pending, cached, session]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  async function connect(code: string) {
    if (!code.trim()) return setError('Введите код команды.');
    await run(async () => {
      const { token, state } = await claimInvite(code.trim());
      await saveSessionToken(token);
      await loadSnapshot(token);
      await persist({ status: 'ready', token, state, pending: [] }, false);
    });
  }

  const mutate: Mutate = async change => {
    if (session.status !== 'ready' || needsRefresh || conflict) return false;
    if (canQueue(change)) {
      return run(async () => {
        const op = operation(session.state, change, randomUUID());
        const next = { ...session, state: preview(session.state, op), pending: [...session.pending, op] };
        await persist(next, true);
        if (!offline && !cached && !pending) await flush(next, false);
      });
    }
    if (offline || pending || cached) {
      setError('Для удаления, отмены или восстановления нужна синхронизация. Обновите данные.');
      return false;
    }
    return run(async () => {
      await persist({ ...session, state: await sendAction(session.token, change) }, false);
    }, true);
  };

  return {
    session, busy, offline, error, notice, pending, cached, conflict, needsRefresh: needsRefresh || conflict, connect,
    refresh: () => refresh(), discardConflict: () => refresh(true), mutate,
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
