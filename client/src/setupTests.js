import '@testing-library/jest-dom';

// Polyfill navigator.locks in jsdom test environment if not supported natively
if (typeof navigator !== 'undefined' && !navigator.locks) {
  const heldLocks = new Set();
  navigator.locks = {
    request: async (name, optionsOrCallback, callback) => {
      const options = typeof optionsOrCallback === 'function' ? {} : optionsOrCallback;
      const cb = typeof optionsOrCallback === 'function' ? optionsOrCallback : callback;

      if (options?.ifAvailable && heldLocks.has(name)) {
        return cb(null);
      }

      heldLocks.add(name);
      try {
        const lock = { name, mode: options?.mode || 'exclusive' };
        return await cb(lock);
      } finally {
        heldLocks.delete(name);
      }
    },
    query: async () => ({ held: Array.from(heldLocks).map((name) => ({ name, mode: 'exclusive' })), pending: [] }),
  };
}
