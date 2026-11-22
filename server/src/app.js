import cors from 'cors';
import express from 'express';
import { ApiError } from './errors/ApiError.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createInventoryRouter } from './routes/inventoryRoutes.js';
import { createCategoryRouter } from './routes/categoryRoutes.js';
import { createProductRouter } from './routes/productRoutes.js';
import { createPurchaseRouter } from './routes/purchaseRoutes.js';
import { createSalesRouter } from './routes/salesRoutes.js';
import { createShopRouter } from './routes/shopRoutes.js';
import { createSupplierRouter } from './routes/supplierRoutes.js';
import { createHealthRouter } from './routes/healthRoutes.js';

export function createApp({
  authClient,
  serviceClient,
  clientUrl,
  supabaseUrl,
  supabaseAnonKey,
  getUserClient,
  storage: customStorage,
  cronSecret,
}) {
  const app = express();

  app.disable('x-powered-by');
  app.use(cors({ origin: clientUrl }));
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/v1/health', (req, res) => {
    res.json({ success: true, message: 'KiranaAI API is running' });
  });
  app.use('/api/v1/health', createHealthRouter({ serviceClient, cronSecret }));

  const shopRouter = createShopRouter({
    authClient,
    serviceClient,
    supabaseUrl,
    supabaseAnonKey,
    getUserClient,
    clientUrl,
  });

  app.use('/api/v1/shops', shopRouter);
  app.use('/api/shops', shopRouter);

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
    }),
  );

  // Sales and billing API.
  app.use(
    '/api/v1/sales',
    createSalesRouter({
      authClient,
      serviceClient,
      getUserClient,
    }),
  );

  app.use(
    '/api/v1/inventory',
    createInventoryRouter({ authClient, serviceClient }),
  );

  app.use((req, res, next) => {
    next(new ApiError(404, 'not_found', 'Route was not found'));
  });

  app.use(errorHandler);

  return app;
}