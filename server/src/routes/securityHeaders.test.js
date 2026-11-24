import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';

describe('SEC-06: Helmet HTTP Security Headers Suite', () => {
  const allowedClientUrl = 'https://kirana-ai.vercel.app';
  const cronSecret = 'test-cron-secret-entropy-123456';

  function createTestApp(rateLimitConfig = {}) {
    const query = {
      select: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: { id: 'shop-record-id' },
        error: null,
      }),
    };

    const serviceClient = {
      from: vi.fn().mockReturnValue(query),
    };

    const app = createApp({
      clientUrl: allowedClientUrl,
      serviceClient,
      cronSecret,
      rateLimitConfig,
    });

    return { app, serviceClient };
  }

  function assertStandardSecurityHeaders(res) {
    // 1. X-Content-Type-Options: nosniff
    expect(res.headers['x-content-type-options']).toBe('nosniff');

    // 2. X-Frame-Options: SAMEORIGIN
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');

    // 3. Referrer-Policy: no-referrer
    expect(res.headers['referrer-policy']).toBe('no-referrer');

    // 4. Strict-Transport-Security: six-month max-age without includeSubDomains or preload
    expect(res.headers['strict-transport-security']).toBe('max-age=15552000');
    expect(res.headers['strict-transport-security']).not.toContain('includeSubDomains');
    expect(res.headers['strict-transport-security']).not.toContain('preload');

    // 5. Cross-Origin-Resource-Policy: cross-origin to permit Vercel SPA consumption
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');

    // 6. Cross-Origin-Opener-Policy: same-origin
    expect(res.headers['cross-origin-opener-policy']).toBe('same-origin');

    // 7. X-DNS-Prefetch-Control: off
    expect(res.headers['x-dns-prefetch-control']).toBe('off');

    // 8. X-Download-Options: noopen
    expect(res.headers['x-download-options']).toBe('noopen');

    // 9. X-Permitted-Cross-Domain-Policies: none
    expect(res.headers['x-permitted-cross-domain-policies']).toBe('none');

    // 10. X-Powered-By must be absent
    expect(res.headers['x-powered-by']).toBeUndefined();

    // 11. Content-Security-Policy must NOT be enabled on JSON API responses
    expect(res.headers['content-security-policy']).toBeUndefined();
  }

  // ---------------------------------------------------------------------------
  // 1. Public health responses
  // ---------------------------------------------------------------------------
  it('includes complete security headers on public /api/v1/health response', async () => {
    const { app } = createTestApp();
    const res = await request(app)
      .get('/api/v1/health')
      .set('Origin', allowedClientUrl);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, message: 'KiranaAI API is running' });
    expect(res.headers['access-control-allow-origin']).toBe(allowedClientUrl);

    assertStandardSecurityHeaders(res);
  });

  // ---------------------------------------------------------------------------
  // 2. Successful authenticated / internal API responses
  // ---------------------------------------------------------------------------
  it('includes complete security headers on successful database health response', async () => {
    const { app } = createTestApp();
    const res = await request(app)
      .get('/api/v1/health/db')
      .set('x-cron-secret', cronSecret)
      .set('Origin', allowedClientUrl);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, database: 'reachable' });
    expect(res.headers['access-control-allow-origin']).toBe(allowedClientUrl);

    assertStandardSecurityHeaders(res);
  });

  // ---------------------------------------------------------------------------
  // 3. 404 Not Found error responses
  // ---------------------------------------------------------------------------
  it('includes complete security headers on 404 error responses with standard error envelope', async () => {
    const { app } = createTestApp();
    const res = await request(app)
      .get('/api/v1/non-existent-endpoint')
      .set('Origin', allowedClientUrl);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'not_found',
        message: 'Route was not found',
      },
    });

    assertStandardSecurityHeaders(res);
  });

  // ---------------------------------------------------------------------------
  // 4. Rate-limit 429 Too Many Requests responses
  // ---------------------------------------------------------------------------
  it('includes complete security headers on 429 rate-limited responses with standard error envelope', async () => {
    const { app } = createTestApp({
      global: { limit: 1, windowMs: 10000 },
    });

    // First request passes
    const res1 = await request(app)
      .get('/api/v1/shops')
      .set('Origin', allowedClientUrl)
      .set('CF-Connecting-IP', '198.51.100.77');
    expect(res1.status).toBe(401); // Unauthorized, but consumed quota

    // Second request hits rate limit
    const res2 = await request(app)
      .get('/api/v1/shops')
      .set('Origin', allowedClientUrl)
      .set('CF-Connecting-IP', '198.51.100.77');

    expect(res2.status).toBe(429);
    expect(res2.body).toEqual({
      success: false,
      error: {
        code: 'too_many_requests',
        message: 'Too many requests, please try again later.',
      },
    });

    // Rate-limit headers present
    expect(res2.headers['retry-after']).toBeDefined();
    expect(res2.headers['ratelimit-policy']).toBeDefined();

    // Security headers present
    assertStandardSecurityHeaders(res2);
  });

  // ---------------------------------------------------------------------------
  // 5. CORS preflight OPTIONS responses
  // ---------------------------------------------------------------------------
  it('includes security headers and preserves CORS headers on preflight OPTIONS requests', async () => {
    const { app } = createTestApp();
    const res = await request(app)
      .options('/api/v1/products')
      .set('Origin', allowedClientUrl)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'Content-Type, Authorization');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(allowedClientUrl);
    expect(res.headers['access-control-allow-methods']).toContain('POST');

    // Security headers are present on preflight response
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['content-security-policy']).toBeUndefined();
  });

  // ---------------------------------------------------------------------------
  // 6. CORS origin rejection preserves security headers
  // ---------------------------------------------------------------------------
  it('pins Access-Control-Allow-Origin to allowed clientUrl and never reflects untrusted origins', async () => {
    const untrustedOrigin = 'https://malicious-site.example.com';
    const { app } = createTestApp();
    const res = await request(app)
      .get('/api/v1/health')
      .set('Origin', untrustedOrigin);

    expect(res.status).toBe(200);
    // Never reflects the untrusted origin; remains pinned to allowed clientUrl
    expect(res.headers['access-control-allow-origin']).not.toBe(untrustedOrigin);
    expect(res.headers['access-control-allow-origin']).toBe(allowedClientUrl);

    assertStandardSecurityHeaders(res);
  });
});
