import { z } from 'zod';

import { STORE_MEMBERSHIP_ROLES } from '../constants.js';

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);

export const CreateStoreSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(1000).optional(),
  country: z.string().max(100).default('Brasil'),
  state: z.string().max(100).default('Ceará'),
  city: z.string().max(100).default('Fortaleza'),
  address: z.string().min(1).max(300),
  lat: latitude,
  lng: longitude,
  phone: z.string().max(40).optional(),
  website: z.string().url().max(300).optional(),
  logo_path: z.string().max(300).optional(),
});

export const UpdateStoreSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  description: z.string().max(1000).nullable().optional(),
  country: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  city: z.string().max(100).optional(),
  address: z.string().min(1).max(300).optional(),
  lat: latitude.optional(),
  lng: longitude.optional(),
  phone: z.string().max(40).nullable().optional(),
  website: z.string().url().max(300).nullable().optional(),
  logo_path: z.string().max(300).nullable().optional(),
});

export const StoreCursorSchema = z.object({
  name: z.string().max(200),
  id: z.string().uuid(),
});

export const AddStoreMemberSchema = z.object({
  user_id: z.string().uuid(),
  role: z.enum(STORE_MEMBERSHIP_ROLES).optional(),
});

export const TransferStoreOwnershipSchema = z.object({
  user_id: z.string().uuid(),
});

export const StoreSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  country: z.string(),
  state: z.string(),
  city: z.string(),
  address: z.string(),
  lat: z.number(),
  lng: z.number(),
  phone: z.string().nullable(),
  website: z.string().nullable(),
  logo_path: z.string().nullable(),
  created_by_user_id: z.string().uuid(),
  is_verified: z.boolean(),
  status: z.enum(['active', 'suspended']),
  suspended_at: z.string().nullable(),
  suspension_reason: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
});

export const StoreMembershipSchema = z.object({
  id: z.string().uuid(),
  store_id: z.string().uuid(),
  user_id: z.string().uuid(),
  role: z.enum(STORE_MEMBERSHIP_ROLES),
  created_at: z.string(),
});

export type CreateStoreInput = z.input<typeof CreateStoreSchema>;
export type UpdateStoreInput = z.input<typeof UpdateStoreSchema>;
export type Store = z.infer<typeof StoreSchema>;
export type StoreMembership = z.infer<typeof StoreMembershipSchema>;
export type AddStoreMemberInput = z.input<typeof AddStoreMemberSchema>;
