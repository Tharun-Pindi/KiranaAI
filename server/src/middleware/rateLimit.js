import { isIP } from 'node:net';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { ApiError } from '../errors/ApiError.js';

export const DEFAULT_RATE_LIMIT_POLICIES = {
  global: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    limit: 600,
  },
  staffInvite: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    limit: 10,
  },
  shopCreation: {
    windowMs: 60 * 60 * 1000, // 1 hour
    limit: 3,
  },
  attachmentUrls: {
    windowMs: 60 * 1000, // 1 minute
    limit: 30,
  },
  transactionalWrites: {
    windowMs: 60 * 1000, // 1 minute
    limit: 120,
  },
  invitationVerify: {
    windowMs: 60 * 1000, // 1 minute
    limit: 60,
  },
  invitationAccept: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    limit: 10,
  },
};

export function getSafeIpKey(req) {
  const rawHeader = req.headers?.['cf-connecting-ip'];
  let clientIp = null;

  if (typeof rawHeader === 'string') {
    const trimmed = rawHeader.trim();
    // Strictly accept exactly one IP address: no commas, valid IPv4 (4) or IPv6 (6)
    if (trimmed.length > 0 && !trimmed.includes(',') && isIP(trimmed) !== 0) {
      clientIp = trimmed;
    }
  }

  if (clientIp) {
    req.rateLimitDiagnostic = {
      ipSource: 'cf-connecting-ip',
    };
    return ipKeyGenerator(clientIp) || '127.0.0.1';
  }

  // Header is missing, empty, malformed, or multiple/comma-separated.
  // Do NOT fall back to caller-controlled X-Forwarded-For or X-Real-IP.
  // Use conservative socket remote address fallback so callers cannot forge their IP.
  req.rateLimitDiagnostic = {
    ipSource: 'socket-fallback',
    headerPresent: rawHeader !== undefined && rawHeader !== null,
  };

  const socketIp = req.socket?.remoteAddress || '127.0.0.1';
  return ipKeyGenerator(socketIp) || '127.0.0.1';
}

export function getSafeUserIpKey(req) {
  const safeIp = getSafeIpKey(req);
  const userId = req.auth?.userId;
  return userId ? `user:${userId}:${safeIp}` : `ip:${safeIp}`;
}

export function createRateLimitHandler(message = 'Too many requests, please try again later.') {
  return (req, res, next, options) => {
    const statusCode = options?.statusCode || 429;
    if (typeof next === 'function') {
      return next(new ApiError(statusCode, 'too_many_requests', message));
    }
    return res.status(statusCode).json({
      success: false,
      error: {
        code: 'too_many_requests',
        message,
      },
    });
  };
}

export function createRateLimiters(overrides = {}) {
  if (overrides.enabled === false) {
    const noop = (req, res, next) => next();
    return {
      globalLimiter: noop,
      staffInviteLimiter: noop,
      shopCreationLimiter: noop,
      attachmentUrlLimiter: noop,
      transactionalWriteLimiter: noop,
      invitationVerifyLimiter: noop,
      invitationAcceptLimiter: noop,
    };
  }

  const globalOpts = { ...DEFAULT_RATE_LIMIT_POLICIES.global, ...overrides.global };
  const staffInviteOpts = { ...DEFAULT_RATE_LIMIT_POLICIES.staffInvite, ...overrides.staffInvite };
  const shopCreationOpts = { ...DEFAULT_RATE_LIMIT_POLICIES.shopCreation, ...overrides.shopCreation };
  const attachmentUrlsOpts = { ...DEFAULT_RATE_LIMIT_POLICIES.attachmentUrls, ...overrides.attachmentUrls };
  const transactionalWritesOpts = { ...DEFAULT_RATE_LIMIT_POLICIES.transactionalWrites, ...overrides.transactionalWrites };
  const invitationVerifyOpts = { ...DEFAULT_RATE_LIMIT_POLICIES.invitationVerify, ...overrides.invitationVerify };
  const invitationAcceptOpts = { ...DEFAULT_RATE_LIMIT_POLICIES.invitationAccept, ...overrides.invitationAccept };

  const globalLimiter = rateLimit({
    windowMs: globalOpts.windowMs,
    limit: globalOpts.limit,
    standardHeaders: 'draft-7',
    legacyHeaders: true,
    keyGenerator: overrides.global?.keyGenerator || getSafeIpKey,
    skip: (req) => {
      if (req.method === 'OPTIONS') {
        return true;
      }
      const rawUrl = req.originalUrl || req.url || '';
      const parsedPath = rawUrl.split('?')[0];
      if (parsedPath === '/api/v1/health' || parsedPath === '/api/v1/health/db' || parsedPath.startsWith('/api/v1/health/')) {
        return true;
      }
      const relPath = (req.path || '').split('?')[0];
      if (relPath === '/health' || relPath === '/health/db' || relPath.startsWith('/health/')) {
        return true;
      }
      return false;
    },
    handler: createRateLimitHandler(),
    store: overrides.stores?.global,
    ...(overrides.globalExtra || {}),
  });

  const staffInviteLimiter = rateLimit({
    windowMs: staffInviteOpts.windowMs,
    limit: staffInviteOpts.limit,
    standardHeaders: 'draft-7',
    legacyHeaders: true,
    keyGenerator: overrides.staffInvite?.keyGenerator || getSafeUserIpKey,
    handler: createRateLimitHandler(),
    store: overrides.stores?.staffInvite,
    ...(overrides.staffInviteExtra || {}),
  });

  const shopCreationLimiter = rateLimit({
    windowMs: shopCreationOpts.windowMs,
    limit: shopCreationOpts.limit,
    standardHeaders: 'draft-7',
    legacyHeaders: true,
    keyGenerator: overrides.shopCreation?.keyGenerator || getSafeUserIpKey,
    handler: createRateLimitHandler(),
    store: overrides.stores?.shopCreation,
    ...(overrides.shopCreationExtra || {}),
  });

  const attachmentUrlLimiter = rateLimit({
    windowMs: attachmentUrlsOpts.windowMs,
    limit: attachmentUrlsOpts.limit,
    standardHeaders: 'draft-7',
    legacyHeaders: true,
    keyGenerator: overrides.attachmentUrls?.keyGenerator || getSafeUserIpKey,
    handler: createRateLimitHandler(),
    store: overrides.stores?.attachmentUrls,
    ...(overrides.attachmentUrlsExtra || {}),
  });

  const transactionalWriteLimiter = rateLimit({
    windowMs: transactionalWritesOpts.windowMs,
    limit: transactionalWritesOpts.limit,
    standardHeaders: 'draft-7',
    legacyHeaders: true,
    keyGenerator: overrides.transactionalWrites?.keyGenerator || getSafeUserIpKey,
    handler: createRateLimitHandler(),
    store: overrides.stores?.transactionalWrites,
    ...(overrides.transactionalWritesExtra || {}),
  });

  const invitationVerifyLimiter = rateLimit({
    windowMs: invitationVerifyOpts.windowMs,
    limit: invitationVerifyOpts.limit,
    standardHeaders: 'draft-7',
    legacyHeaders: true,
    keyGenerator: overrides.invitationVerify?.keyGenerator || getSafeIpKey,
    handler: createRateLimitHandler(),
    store: overrides.stores?.invitationVerify,
    ...(overrides.invitationVerifyExtra || {}),
  });

  const invitationAcceptLimiter = rateLimit({
    windowMs: invitationAcceptOpts.windowMs,
    limit: invitationAcceptOpts.limit,
    standardHeaders: 'draft-7',
    legacyHeaders: true,
    keyGenerator: overrides.invitationAccept?.keyGenerator || getSafeUserIpKey,
    handler: createRateLimitHandler(),
    store: overrides.stores?.invitationAccept,
    ...(overrides.invitationAcceptExtra || {}),
  });

  return {
    globalLimiter,
    staffInviteLimiter,
    shopCreationLimiter,
    attachmentUrlLimiter,
    transactionalWriteLimiter,
    invitationVerifyLimiter,
    invitationAcceptLimiter,
  };
}
