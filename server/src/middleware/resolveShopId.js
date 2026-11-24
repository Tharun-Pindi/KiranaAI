import { ApiError } from '../errors/ApiError.js';

/**
 * Resolves the canonical shop_id for authorization and route execution.
 *
 * Rules:
 * 1. Checks all potential parameter locations: req.body, req.query, req.params.
 * 2. If shop_id is supplied in multiple locations, all values must match exactly.
 *    Any discrepancy immediately returns a 400 invalid_request error.
 * 3. For GET and DELETE requests, unvalidated body parameters must never satisfy
 *    or override query/param requirements.
 * 4. Returns the resolved shopId or an ApiError.
 *
 * @param {import('express').Request} req
 * @returns {{ shopId?: string, error?: ApiError }}
 */
export function resolveShopId(req) {
  const bodyShopId = req.body?.shop_id;
  const queryShopId = req.query?.shop_id;
  const paramShopId = req.params?.shop_id || req.params?.shopId;

  const provided = [];
  if (bodyShopId !== undefined && bodyShopId !== null) {
    provided.push({ source: 'body', value: bodyShopId });
  }
  if (queryShopId !== undefined && queryShopId !== null) {
    provided.push({ source: 'query', value: queryShopId });
  }
  if (paramShopId !== undefined && paramShopId !== null) {
    provided.push({ source: 'params', value: paramShopId });
  }

  if (provided.length === 0) {
    return { error: new ApiError(400, 'invalid_request', 'shop_id is required') };
  }

  const primaryValue = provided[0].value;
  for (let i = 1; i < provided.length; i++) {
    if (provided[i].value !== primaryValue) {
      return {
        error: new ApiError(400, 'invalid_request', 'Conflicting shop_id provided in request'),
      };
    }
  }

  if (['GET', 'DELETE'].includes(req.method) && queryShopId === undefined && paramShopId === undefined) {
    return {
      error: new ApiError(400, 'invalid_request', 'shop_id is required in query parameters'),
    };
  }

  const shopId = queryShopId || paramShopId || bodyShopId;
  return { shopId };
}
