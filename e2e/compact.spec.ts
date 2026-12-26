import { test, expect, type Page } from '@playwright/test';
import type { ApiAction, AppState } from '../src/domain/types';

const today = '2026-08-16';
const key = 'pvz.workspaceToken';
const state: AppState = {
  location: { id: 'main', name: 'Пункт выдачи на очень длинной улице, дом 12' },
  employees: ['Ольга', 'Лиза', 'Александра с очень длинной фамилией'].map((name, i) => ({
    id: String(i), name, dailyRate: 2500, active: true, color: '#7c3aed',
    createdAt: '2026-01-01T12:00:00Z',
    rateHistory: [{ effectiveFrom: '2026-01-01', weekdayRate: 2500, weekendRate: 2500 }],
  })),
  shifts: [{ id: 's', employeeId: '0', date: today }],
  dayNotes: [],
  payments: [],
};

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(today + 'T12:00:00Z'));
  await page.addInitScript(k => localStorage.setItem(k, 'existing-session'), key);
});

async function withinScreen(page: Page) {
  const overflow = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('[role="button"],[role="tab"],input')).filter(el => {
      const box = el.getBoundingClientRect();
      return box.width && (box.left < -1 || box.right > window.innerWidth + 1);
    }).map(el => el.getAttribute('data-testid') ?? el.textContent);
  });
  expect(overflow).toEqual([]);
}

for (const [width, height] of [[320, 568], [360, 640], [390, 844]]) {
  test(`six-week calendar, dialogs and shifts at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    let shifts = state.shifts;
    await page.route('**/api/state', async route => {
      const req = route.request();
      expect(req.headers().authorization).toBe('Bearer existing-session');
      if (req.method() === 'POST') {
        const action = req.postDataJSON().change;
        expect(action).toEqual({ action: 'toggleShift', employeeId: '1', date: today });
        shifts = shifts.length === 1 ? [...shifts, { id: 's2', employeeId: '1', date: today }] : state.shifts;
      }
      await route.fulfill({ json: { ...state, shifts } });
    });
    await page.goto('/');
    await expect(page.getByTestId('day-31')).toBeInViewport({ ratio: .98 });
    await expect(page.getByTestId('tab-team')).toBeInViewport();
    const box = await page.getByTestId('day-16').boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(43);
    expect(box!.height).toBeGreaterThanOrEqual(48);
    await withinScreen(page);
    await page.getByTestId('day-16').tap();
    await withinScreen(page);
    await page.getByTestId('assign-employee-Лиза').tap();
    await expect(page.getByTestId('day-16').getByLabel('Сотрудник Лиза')).toBeVisible();
    await page.getByTestId('tab-payments').tap();
    await expect(page.getByTestId('total-due')).toHaveText('2 500 ₽');
    await expect(page.getByTestId('open-payment-history-Лиза')).toContainText('0,5 смены');
    await withinScreen(page);
    await page.getByTestId('open-payment').tap();
    await expect(page.getByTestId('save-payment')).toBeInViewport();
    await withinScreen(page);
    await page.getByTestId('payment-employee-Ольга').tap();
    await page.getByTestId('payment-amount').fill('50');
    await page.setViewportSize({ width, height: 300 });
    await page.getByTestId('payment-comment').fill('Аванс');
    await page.getByTestId('save-payment').scrollIntoViewIfNeeded();
    await expect(page.getByTestId('save-payment')).toBeInViewport({ ratio: .95 });
    await withinScreen(page);
    await page.getByTestId('close-payment').tap();
    await page.setViewportSize({ width, height });
    await page.getByTestId('tab-team').tap();
    await page.getByTestId('team-employee-Лиза').tap();
    await withinScreen(page);
    await page.getByTestId('tab-schedule').tap();
    await page.getByTestId('day-16').tap();
    await page.getByTestId('assign-employee-Лиза').tap();
    await expect(page.getByTestId('day-16').getByLabel('Сотрудник Лиза')).toHaveCount(0);
    await page.getByRole('button', { name: 'Следующий месяц' }).tap();
    await expect(page.getByTestId('selected-date')).toContainText('1 сентября');
    await page.getByTestId('today').tap();
    await expect(page.getByTestId('selected-date')).toContainText('16 августа');
  });
}

test('failed bootstrap keeps the session, retry loads data and 401 returns to the invite', async ({ page }) => {
  let reads = 0;
  await page.route('**/api/state', async route => {
    expect(route.request().method()).toBe('GET');
    reads++;
    if (reads === 1) return route.abort();
    if (reads === 2) return route.fulfill({ json: state });
    return route.fulfill({ status: 401, json: { error: 'UNAUTHORIZED' } });
  });
  await page.goto('/');
  await expect(page.getByTestId('retry-load')).toBeVisible();
  expect(await page.evaluate(k => localStorage.getItem(k), key)).toBe('existing-session');
  await page.getByTestId('retry-load').tap();
  await expect(page.getByTestId('total-due')).toHaveText('2 500 ₽');
  await page.getByTestId('refresh').tap();
  await expect(page.getByTestId('invite-code-input')).toBeVisible();
  await expect(page.getByTestId('total-due')).toHaveCount(0);
  expect(await page.evaluate(k => localStorage.getItem(k), key)).toBeNull();
});

test('a lost confirmation reuses the original payment UUID after a reload', async ({ page }) => {
  const ids: string[] = [];
  const payments: AppState['payments'] = [];
  await page.route('**/api/state', async route => {
    if (route.request().method() === 'POST') {
      const op = route.request().postDataJSON();
      expect(op.change).toMatchObject({ action: 'addPayment', employeeId: '0', amount: 500, paidAt: today });
      ids.push(op.id);
      if (!payments.length) {
        payments.push({ id: op.id, employeeId: '0', amount: 500, paidAt: today, kind: 'payment', comment: '' });
        return route.abort('failed');
      }
    }
    await route.fulfill({ json: { ...state, payments } });
  });
  await page.goto('/');
  await page.getByTestId('tab-payments').tap();
  await page.getByTestId('open-payment').tap();
  await page.getByTestId('payment-employee-Ольга').tap();
  await page.getByTestId('payment-amount').fill('500');
  await page.getByTestId('save-payment').tap();
  await expect(page.getByTestId('sync-status')).toContainText('Не отправлено 1');
  await expect(page.getByTestId('total-due')).toHaveText('2 000 ₽');
  await page.reload();
  await expect(page.getByTestId('synced')).toBeVisible();
  await expect(page.getByTestId('total-due')).toHaveText('2 000 ₽');
  expect(ids).toHaveLength(2);
  expect(ids[0]).toBeTruthy();
  expect(ids[0]).toBe(ids[1]);
});

test('offline cold launch preserves edits and syncs on reconnection', async ({ page, context }) => {
  let disconnected = false;
  const writes: ApiAction[] = [];
  await page.route('**/api/state', async route => {
    if (disconnected) return route.abort('internetdisconnected');
    if (route.request().method() === 'POST') writes.push(route.request().postDataJSON().change);
    return route.fulfill({ json: { ...state, shifts: writes.length
      ? [...state.shifts, {id:'extra',employeeId:'1',date:today}] : state.shifts } });
  });
  await page.goto('/');
  await expect(page.getByTestId('sync-status')).toContainText('Синхронизировано');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  disconnected = true;
  await context.setOffline(true);
  await page.reload();
  await page.getByTestId('day-16').tap();
  await page.getByTestId('assign-employee-Лиза').tap();
  await expect(page.getByTestId('sync-status')).toContainText('Не отправлено 1');
  const encrypted = await page.evaluate(() => localStorage.getItem('pvz.snapshot.v1'));
  expect(encrypted).toBeTruthy();
  expect(encrypted).not.toContain('Лиза');
  await page.reload();
  await expect(page.getByTestId('day-16').getByLabel('Сотрудник Лиза')).toBeVisible();
  expect(writes).toEqual([]);
  disconnected = false;
  await context.setOffline(false);
  await expect(page.getByTestId('synced')).toBeVisible();
  expect(writes).toEqual([{ action:'toggleShift', employeeId:'1', date:today }]);
  await expect(page.getByTestId('sync-status')).toContainText('Синхронизировано');
});

test('an incomplete response never replaces a valid snapshot', async ({ page }) => {
  let reads = 0;
  await page.route('**/api/state', route => {
    expect(route.request().method()).toBe('GET');
    reads++;
    return route.fulfill({ json: reads === 2 ? { employees: [] } : state });
  });
  await page.goto('/');
  await expect(page.getByTestId('total-due')).toHaveText('2 500 ₽');
  await page.getByTestId('refresh').tap();
  await expect(page.getByText(/неполные данные/)).toBeVisible();
  await expect(page.getByTestId('total-due')).toHaveText('2 500 ₽');
  await page.getByTestId('refresh').tap();
  await expect(page.getByText(/неполные данные/)).toHaveCount(0);
});

test('rates default to today, invalid dates and empty amounts cannot overwrite history', async ({ page }) => {
  const actions: ApiAction[] = [];
  await page.route('**/api/state', route => {
    if (route.request().method() === 'POST') actions.push(route.request().postDataJSON().change);
    return route.fulfill({ json: state });
  });
  await page.goto('/');
  await page.getByTestId('tab-team').tap();
  await page.getByTestId('team-employee-Ольга').tap();
  await page.getByTestId('edit-employee-rates-Ольга').tap();
  const date = page.getByTestId('employee-rate-effective-from');
  await expect(date).toHaveValue('16.08.2026');
  await date.fill('31.02.2026');
  await page.getByTestId('save-employee-rates').tap();
  await expect(page.getByText(/Проверьте дату/)).toBeVisible();
  await date.fill('01.01.2026');
  await expect(page.getByText(/будет заменена/)).toBeVisible();
  await page.getByTestId('edit-employee-weekday-rate').fill('');
  await page.getByTestId('save-employee-rates').tap();
  await expect(page.getByText(/обе ставки целыми/)).toBeVisible();
  expect(actions).toEqual([]);
  await date.fill('16.08.2026');
  await page.getByTestId('edit-employee-weekday-rate').fill('3000');
  await page.getByTestId('save-employee-rates').tap();
  await expect(page.getByTestId('save-employee-rates')).toHaveCount(0);
  expect(actions).toEqual([{ action: 'updateEmployeeRates', employeeId: '0', effectiveFrom: today,
    weekdayRate: 3000, weekendRate: 2500 }]);
});
