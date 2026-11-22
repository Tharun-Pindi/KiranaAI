import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { loadEnv } from '../config/env.js';

const cronSecret = 'test-cron-secret-with-sufficient-entropy';

function createHealthApp(options = {}) {
  const configuredSecret = Object.prototype.hasOwnProperty.call(options, 'configuredSecret')
    ? options.configuredSecret
    : cronSecret;
  const queryResult = options.queryResult ?? {
    data: { id: 'database-record-id' },
    error: null,
  };
  const query = {
    select: vi.fn(),
    limit: vi.fn(),
    maybeSingle: vi.fn(),
  };
  query.select.mockReturnValue(query);
  query.limit.mockReturnValue(query);
  query.maybeSingle.mockResolvedValue(queryResult);

  const serviceClient = {
    from: vi.fn().mockReturnValue(query),
  };
  const app = createApp({
    clientUrl: 'http://localhost:5173',
    serviceClient,
    cronSecret: configuredSecret,
  });

  return { app, query, serviceClient };
}

describe('database health endpoint', () => {
  it('rejects a request without the cron secret', async () => {
    const { app, serviceClient } = createHealthApp();
    const response = await request(app).get('/api/v1/health/db');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('unauthorized');
    expect(serviceClient.from).not.toHaveBeenCalled();
  });

  it('rejects an incorrect cron secret', async () => {
    const { app, serviceClient } = createHealthApp();
    const response = await request(app)
      .get('/api/v1/health/db')
      .set('x-cron-secret', 'wrong-secret');

    expect(response.status).toBe(401);
    expect(serviceClient.from).not.toHaveBeenCalled();
  });

  it('queries at most one harmless field and returns no database records', async () => {
    const { app, query, serviceClient } = createHealthApp();
    const response = await request(app)
      .get('/api/v1/health/db')
      .set('x-cron-secret', cronSecret);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true, database: 'reachable' });
    expect(JSON.stringify(response.body)).not.toContain('database-record-id');
    expect(serviceClient.from).toHaveBeenCalledWith('shops');
    expect(query.select).toHaveBeenCalledWith('id');
    expect(query.limit).toHaveBeenCalledWith(1);
    expect(query.maybeSingle).toHaveBeenCalledOnce();
  });

  it('returns a generic unavailable response when the database query fails', async () => {
    const { app } = createHealthApp({
      queryResult: {
        data: null,
        error: new Error('sensitive database details'),
      },
    });
    const response = await request(app)
      .get('/api/v1/health/db')
      .set('x-cron-secret', cronSecret);

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'database_unavailable',
        message: 'Database health check failed',
      },
    });
    expect(JSON.stringify(response.body)).not.toContain('sensitive database details');
  });

  it('fails closed in production when CRON_SECRET is not configured', async () => {
    const env = loadEnv({
      NODE_ENV: 'production',
      CLIENT_URL: 'https://kirana.example',
      SUPABASE_URL: 'https://project.supabase.co',
      SUPABASE_ANON_KEY: 'test-anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
    });
    const { app, serviceClient } = createHealthApp({
      configuredSecret: env.cronSecret,
    });
    const response = await request(app)
      .get('/api/v1/health/db')
      .set('x-cron-secret', cronSecret);

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('health_check_unavailable');
    expect(serviceClient.from).not.toHaveBeenCalled();
  });
});
