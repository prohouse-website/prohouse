import test from 'node:test';
import assert from 'node:assert/strict';
import { vendorAPI } from '../src/vendor-proxy.js';

test('branded vendor login forwards the code challenge and keeps website cookies private', async () => {
  const previousFetch = globalThis.fetch;
  let forwarded;
  globalThis.fetch = async request => {
    forwarded = request;
    return Response.json({ok: true}, {headers: {'Set-Cookie': 'ph_cleaner_session=valid; Path=/; HttpOnly; Secure; SameSite=Strict'}});
  };
  try {
    const origin = 'https://www.prohouse.com.au';
    const request = new Request(`${origin}/api/vendors/auth/verify`, {
      method: 'POST',
      headers: {
        Origin: origin,
        Cookie: 'analytics=yes; ph_cleaner_challenge=challenge123; ph_cleaner_session=existing; preference=dark',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({code: '12345678'})
    });
    const response = await vendorAPI(request, 'https://new-vendor-agreement-portal-prohouse.hi-07f.workers.dev');
    assert.equal(response.status, 200);
    assert.equal(new URL(forwarded.url).pathname, '/api/vendors/auth/verify');
    assert.equal(forwarded.headers.get('Origin'), 'https://new-vendor-agreement-portal-prohouse.hi-07f.workers.dev');
    assert.equal(forwarded.headers.get('Cookie'), 'ph_cleaner_challenge=challenge123; ph_cleaner_session=existing');
    assert.match(response.headers.get('Set-Cookie'), /ph_cleaner_session=valid/);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('requests without portal cookies do not send unrelated cookies upstream', async () => {
  const previousFetch = globalThis.fetch;
  let forwardedCookie;
  globalThis.fetch = async request => {
    forwardedCookie = request.headers.get('Cookie');
    return Response.json({ready: true});
  };
  try {
    const response = await vendorAPI(new Request('https://www.prohouse.com.au/api/vendors/status', {
      headers: {Cookie: 'analytics=yes; preference=dark'}
    }), 'https://new-vendor-agreement-portal-prohouse.hi-07f.workers.dev');
    assert.equal(response.status, 200);
    assert.equal(forwardedCookie, null);
  } finally {
    globalThis.fetch = previousFetch;
  }
});
