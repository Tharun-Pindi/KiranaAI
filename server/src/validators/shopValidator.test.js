import { describe, expect, it } from 'vitest';
import {
  createShopSchema,
  permissionsSchema,
  addStaffSchema,
  updateStaffSchema,
  staffParamsSchema,
} from './shopValidator.js';

describe('shopValidator', () => {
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

  describe('permissionsSchema', () => {
    it('accepts valid module permissions', () => {
      const valid = permissionsSchema.safeParse({
        products: { manage: true },
        inventory: { view: true, receive: true, adjust: false, damage: true, reconcile: false },
        sales: { view: true, create: true, return: false },
        purchases: { view: true, create: true, return: true },
        suppliers: { manage: true },
      });
      expect(valid.success).toBe(true);
      expect(valid.data.products.manage).toBe(true);
    });

    it('accepts empty permissions object', () => {
      const valid = permissionsSchema.safeParse({});
      expect(valid.success).toBe(true);
      expect(valid.data).toEqual({});
    });

    it('rejects unknown modules', () => {
      const invalid = permissionsSchema.safeParse({
        unknown_module: { manage: true },
      });
      expect(invalid.success).toBe(false);
    });

    it('rejects unknown actions in valid modules', () => {
      const invalid = permissionsSchema.safeParse({
        inventory: { delete: true },
      });
      expect(invalid.success).toBe(false);
    });

    it('rejects non-boolean permission values', () => {
      const invalid = permissionsSchema.safeParse({
        sales: { create: 'yes' },
      });
      expect(invalid.success).toBe(false);
    });
  });

  describe('addStaffSchema', () => {
    it('accepts valid email with default empty permissions', () => {
      const valid = addStaffSchema.safeParse({
        email: 'STAFF@example.com',
      });
      expect(valid.success).toBe(true);
      expect(valid.data.email).toBe('staff@example.com');
      expect(valid.data.permissions).toEqual({});
    });

    it('accepts valid email with provided permissions', () => {
      const valid = addStaffSchema.safeParse({
        email: 'staff@kirana.store',
        permissions: {
          inventory: { view: true, receive: true },
        },
      });
      expect(valid.success).toBe(true);
      expect(valid.data.email).toBe('staff@kirana.store');
      expect(valid.data.permissions.inventory.view).toBe(true);
    });

    it('rejects invalid email addresses', () => {
      expect(addStaffSchema.safeParse({ email: 'not-an-email' }).success).toBe(false);
      expect(addStaffSchema.safeParse({ email: '' }).success).toBe(false);
      expect(addStaffSchema.safeParse({}).success).toBe(false);
    });

    it('rejects unexpected or spoofed fields', () => {
      const spoofed = addStaffSchema.safeParse({
        email: 'staff@example.com',
        role: 'owner',
      });
      expect(spoofed.success).toBe(false);
    });
  });

  describe('updateStaffSchema', () => {
    it('accepts valid permissions object', () => {
      const valid = updateStaffSchema.safeParse({
        permissions: {
          sales: { view: true, create: true },
        },
      });
      expect(valid.success).toBe(true);
      expect(valid.data.permissions.sales.create).toBe(true);
    });

    it('rejects unexpected fields', () => {
      const spoofed = updateStaffSchema.safeParse({
        permissions: {},
        role: 'owner',
      });
      expect(spoofed.success).toBe(false);
    });
  });

  describe('staffParamsSchema', () => {
    it('accepts valid shopId and userId UUIDs', () => {
      const valid = staffParamsSchema.safeParse({
        shopId: 'f4b51d14-a59a-4a43-88e7-5f7637e2bbd4',
        userId: '1c1444fc-c664-49dc-8d81-112a6e455c7b',
      });
      expect(valid.success).toBe(true);
    });

    it('accepts valid shopId without userId', () => {
      const valid = staffParamsSchema.safeParse({
        shopId: 'f4b51d14-a59a-4a43-88e7-5f7637e2bbd4',
      });
      expect(valid.success).toBe(true);
    });

    it('rejects invalid UUIDs', () => {
      expect(staffParamsSchema.safeParse({ shopId: 'invalid-id' }).success).toBe(false);
      expect(
        staffParamsSchema.safeParse({
          shopId: 'f4b51d14-a59a-4a43-88e7-5f7637e2bbd4',
          userId: 'bad-uuid',
        }).success
      ).toBe(false);
    });
  });
});
