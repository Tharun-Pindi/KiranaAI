import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { ApiError } from './errors/ApiError.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createRateLimiters } from './middleware/rateLimit.js';
import { createInventoryRouter } from './routes/inventoryRoutes.js';
import { createCategoryRouter } from './routes/categoryRoutes.js';
import { createProductRouter } from './routes/productRoutes.js';
import { createPurchaseRouter } from './routes/purchaseRoutes.js';
import { createSalesRouter } from './routes/salesRoutes.js';
import { createShopRouter } from './routes/shopRoutes.js';
import { createSupplierRouter } from './routes/supplierRoutes.js';
import { createHealthRouter } from './routes/healthRoutes.js';
import { createInvitationRouter } from './routes/invitationRoutes.js';

export function createApp({
  authClient,
  serviceClient,
  clientUrl,
  supabaseUrl,
  supabaseAnonKey,
  getUserClient,
  storage: customStorage,
  cronSecret,
  rateLimitConfig,
}) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      strictTransportSecurity: {
        maxAge: 15552000,
        includeSubDomains: false,
        preload: false,
      },
    }),
  );

  app.use(cors({ origin: clientUrl }));
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/v1/health', (req, res) => {
    res.json({ success: true, message: 'KiranaAI API is running' });
  });
  app.use('/api/v1/health', createHealthRouter({ serviceClient, cronSecret }));

  const rateLimiters = createRateLimiters(rateLimitConfig);
  app.use(['/api/v1', '/api/shops'], rateLimiters.globalLimiter);

  const shopRouter = createShopRouter({
    authClient,
    serviceClient,
    supabaseUrl,
    supabaseAnonKey,
    getUserClient,
    clientUrl,
    staffInviteLimiter: rateLimiters.staffInviteLimiter,
    shopCreationLimiter: rateLimiters.shopCreationLimiter,
  });

  app.use('/api/v1/shops', shopRouter);
  app.use('/api/shops', shopRouter);

  const invitationRouter = createInvitationRouter({
    authClient,
    serviceClient,
    supabaseUrl,
    supabaseAnonKey,
    getUserClient,
    invitationVerifyLimiter: rateLimiters.invitationVerifyLimiter,
    invitationAcceptLimiter: rateLimiters.invitationAcceptLimiter,
  });
  app.use('/api/v1/invitations', invitationRouter);

  app.use(
    '/api/v1/categories',
    createCategoryRouter({ authClient, serviceClient }),
  );

  app.use(
    '/api/v1/products',
    createProductRouter({ authClient, serviceClient }),
  );

  app.use(
    '/api/v1/suppliers',
    createSupplierRouter({ authClient, serviceClient }),
  );

  app.use(
    '/api/v1/purchases',
    createPurchaseRouter({
      authClient,
      serviceClient,
      getUserClient,
      storage: customStorage,
      attachmentUrlLimiter: rateLimiters.attachmentUrlLimiter,
      transactionalWriteLimiter: rateLimiters.transactionalWriteLimiter,
    }),
  );

  // Sales and billing API.
  app.use(
    '/api/v1/sales',
    createSalesRouter({
      authClient,
      serviceClient,
      getUserClient,
      transactionalWriteLimiter: rateLimiters.transactionalWriteLimiter,
    }),
  );

  app.use(
    '/api/v1/inventory',
    createInventoryRouter({
      authClient,
      serviceClient,
      transactionalWriteLimiter: rateLimiters.transactionalWriteLimiter,
    }),
  );

  app.use((req, res, next) => {
    next(new ApiError(404, 'not_found', 'Route was not found'));
  });

  app.use(errorHandler);

  return app;
}