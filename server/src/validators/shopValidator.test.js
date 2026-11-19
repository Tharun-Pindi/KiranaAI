import { describe, expect, it } from 'vitest';
import { createShopSchema } from './shopValidator.js';

describe('createShopSchema', () => {
  it('accepts valid shop names', () => {
    const valid = createShopSchema.safeParse({ name: 'Sri Krishna General Stores' });
    expect(valid.success).toBe(true);
    expect(valid.data.name).toBe('Sri Krishna General Stores');
  });

  it('trims leading and trailing whitespace', () => {
    const valid = createShopSchema.safeParse({ name: '  My Kirana Shop  ' });
    expect(valid.success).toBe(true);
    expect(valid.data.name).toBe('My Kirana Shop');
  });

  it('rejects empty or whitespace-only names', () => {
    expect(createShopSchema.safeParse({ name: '' }).success).toBe(false);
    expect(createShopSchema.safeParse({ name: '   ' }).success).toBe(false);
  });

  it('rejects names exceeding 120 characters', () => {
    const longName = 'A'.repeat(121);
    expect(createShopSchema.safeParse({ name: longName }).success).toBe(false);
  });

  it('rejects extra or spoofed fields such as owner_id and user_id', () => {
    const spoofed = createShopSchema.safeParse({
      name: 'Valid Shop',
      owner_id: '1c1444fc-c664-49dc-8d81-112a6e455c7b',
    });
    expect(spoofed.success).toBe(false);

    const spoofedUser = createShopSchema.safeParse({
      name: 'Valid Shop',
      user_id: '1c1444fc-c664-49dc-8d81-112a6e455c7b',
    });
    expect(spoofedUser.success).toBe(false);
  });
});
