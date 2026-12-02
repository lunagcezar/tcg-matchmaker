import { z } from 'zod';

export const SignupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  username: z
    .string()
    .min(3)
    .max(30)
    .regex(/^[a-zA-Z0-9_]+$/),
});

export const SignupRequestSchema = SignupSchema.extend({
  accepted_privacy: z.literal(true, {
    errorMap: () => ({ message: 'You must accept the privacy policy' }),
  }),
  turnstile_token: z.string().min(1).optional(),
});

export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

export const IdentifierLoginSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(3)
    .max(255)
    // Only a plain username or an email; prevents PostgREST filter injection.
    .refine(
      (value) => /^[a-zA-Z0-9_]+$/.test(value) || /^[^\s,()]+@[^\s,()]+\.[^\s,()]+$/.test(value),
      {
        message: 'Invalid identifier',
      },
    ),
  password: z.string().min(1).max(128),
});

export const UserSchema = z.object({
  id: z.string().uuid(),
  username: z.string(),
  role: z.enum(['player', 'organizer', 'admin']),
  avatar_path: z.string().nullable(),
  created_at: z.string(),
});

export const ProfileUpdateSchema = z.object({
  username: z
    .string()
    .min(3)
    .max(30)
    .regex(/^[a-zA-Z0-9_]+$/)
    .optional(),
});

export const OnboardingStatusSchema = z.object({
  hasAdmin: z.boolean(),
});

export const UserResponseSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  username: z.string(),
  role: z.enum(['player', 'organizer', 'admin']),
  avatar_path: z.string().nullable(),
  banned_at: z.string().nullable(),
  suspended_at: z.string().nullable(),
  created_at: z.string(),
});

export const ProfileSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  username: z.string(),
  role: z.enum(['player', 'organizer', 'admin']),
  avatar_path: z.string().nullable(),
  created_at: z.string(),
});

export const AccountActionResponseSchema = z.object({
  success: z.boolean(),
});

export type SignupInput = z.input<typeof SignupSchema>;
export type SignupRequestInput = z.input<typeof SignupRequestSchema>;
export type LoginInput = z.input<typeof LoginSchema>;
export type IdentifierLoginInput = z.input<typeof IdentifierLoginSchema>;
export type User = z.infer<typeof UserSchema>;
export type ProfileUpdate = z.input<typeof ProfileUpdateSchema>;
export type Profile = z.infer<typeof ProfileSchema>;
export type OnboardingStatus = z.infer<typeof OnboardingStatusSchema>;
export type UserResponse = z.infer<typeof UserResponseSchema>;
export type AccountActionResponse = z.infer<typeof AccountActionResponseSchema>;
