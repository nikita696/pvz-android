import { afterEach, expect, it, vi } from 'vitest';
import { apiRoutes, createTransport } from './transport';

afterEach(() => vi.unstubAllGlobals());

it('reaches the second route after a failed connection and sticks to it for the next write', async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(Response.json({ location: {} })).mockRejectedValueOnce(new TypeError('lost reply'));
  vi.stubGlobal('fetch', fetch);
  const api = createTransport(apiRoutes());
  await api.read({Authorization: 'Bearer example'});
  await expect(api.post('/api/state', {})).rejects.toMatchObject({ status: 0 });
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch.mock.calls.map(call => call[0])).toEqual([apiRoutes()[0], apiRoutes()[1], apiRoutes()[1]].map(base => base + '/api/state'));
});

it('probes with no code before sending the invite once', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response('blocked', { status: 403 }))
    .mockResolvedValueOnce(Response.json({error: 'UNAUTHORIZED'}, {status: 401}))
    .mockResolvedValueOnce(Response.json({token: 'example'}));
  vi.stubGlobal('fetch', fetch);
  const api = createTransport(apiRoutes());
  await api.post('/api/invites/claim', {code:'test'});
  expect(fetch.mock.calls.map(call => call[1].body)).toEqual([undefined,undefined,'{"code":"test"}']);
  expect(fetch.mock.calls[2][0]).toBe(apiRoutes()[1] + '/api/invites/claim');
});

it('never routes dev or custom credentials through production, nor retries a rejected session', async () => {
  expect(apiRoutes('http://localhost')).toEqual(['']);
  expect(apiRoutes(undefined, 'https://test.invalid/')).toEqual(['https://test.invalid']);
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({error:'UNAUTHORIZED'}, {status:401}));
  vi.stubGlobal('fetch', fetch);
  const result = await createTransport(apiRoutes()).read({Authorization:'Bearer invalid'});
  expect(result.status).toBe(401);
  expect(fetch).toHaveBeenCalledTimes(1);
});
