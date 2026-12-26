import type { Operation } from './domain/offline';
import { Platform } from 'react-native';

import type { ApiAction, AppState } from './domain/types';

import { ApiRequestError, apiRoutes, createTransport } from './transport';

export { ApiRequestError };

const api = createTransport(apiRoutes(
  Platform.OS === 'web' ? window.location.origin : undefined,
  process.env.EXPO_PUBLIC_API_BASE_URL,
));

type WorkspacePayload = { token: string; state: AppState };

function unwrap(result: Awaited<ReturnType<typeof api.read>>) {
  if (!result.ok) {
    const { data, status } = result;
    throw new ApiRequestError(getApiError(data, status), status, data.error ?? 'HTTP_' + status);
  }
  return result.data as unknown;
}

export async function fetchState(token: string): Promise<AppState> {
  return readState(unwrap(await api.read(getAuthHeaders(token))) as AppState);
}

export async function sendAction(token: string, action: ApiAction | Operation): Promise<AppState> {
  return readState(unwrap(await api.post('/api/state', action, getAuthHeaders(token))) as AppState);
}

export async function claimInvite(code: string): Promise<WorkspacePayload> {
  const payload = unwrap(await api.post('/api/invites/claim', { code })) as WorkspacePayload;
  if (!payload || typeof payload.token !== 'string' || !payload.token.trim()) {
    throw new Error('Не удалось получить код подключения от сервера.');
  }
  return { token: payload.token, state: readState(payload.state) };
}

// A malformed HTTP 200 must never replace the last valid snapshot, or be
// exported as a valid backup. Do not normalize live data through the importer.
export function readState(state: AppState): AppState {
  if (
    typeof state?.location?.name !== 'string' ||
    !Array.isArray(state.employees) ||
    !Array.isArray(state.shifts) ||
    !Array.isArray(state.payments) ||
    !Array.isArray(state.dayNotes) ||
    (state.openings !== undefined && !Array.isArray(state.openings))
  ) throw new Error('Сервер вернул неполные данные. Обновите их ещё раз.');
  return state;
}

function getAuthHeaders(token: string) {
  return {
    Authorization: `Bearer ${token}`,
  };
}

function getApiError(payload: { error?: string; message?: string }, status: number): string {
  if (payload.error === 'DATABASE_URL_MISSING') {
    return '\u0411\u0430\u0437\u0430 Neon \u0435\u0449\u0451 \u043d\u0435 \u043f\u043e\u0434\u043a\u043b\u044e\u0447\u0435\u043d\u0430.';
  }

  if (payload.error === 'UNAUTHORIZED') {
    return '\u041d\u0443\u0436\u043d\u043e \u0441\u043d\u043e\u0432\u0430 \u043f\u043e\u0434\u043a\u043b\u044e\u0447\u0438\u0442\u044c \u041f\u0412\u0417.';
  }

  if (payload.error === 'INVALID_INVITE_CODE') {
    return '\u041a\u043e\u0434 \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d \u0438\u043b\u0438 \u0431\u043e\u043b\u044c\u0448\u0435 \u043d\u0435 \u0434\u0435\u0439\u0441\u0442\u0432\u0443\u0435\u0442.';
  }

  if (payload.error === 'CONFIG_MISSING') {
    return 'Код команды ещё не настроен на сервере.';
  }

  if (payload.error === 'PAYMENT_NOT_FOUND') {
    return 'Эта запись уже изменена или удалена на другом устройстве. Обнови данные и попробуй ещё раз.';
  }

  if (payload.error === 'PAYMENT_UNDO_UNAVAILABLE') {
    return 'Время отмены истекло или запись уже была восстановлена.';
  }

  if (payload.error === 'BAD_REQUEST') {
    return 'Проверь сумму, дату и тип выплаты.';
  }

  return payload.message ?? payload.error ?? `HTTP_${status}`;
}
