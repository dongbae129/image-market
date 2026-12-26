import { z } from 'zod';

export const loginCredentials = z.object({
  userId: z.string().min(1),
  password: z.string().min(1)
});

export const loginSession = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  acEx: z.int().positive(),
  reEx: z.int().positive()
});

export const pendingLogin = z.object({
  pendingDeletion: z.literal(true),
  deletionRequestedAt: z.iso.datetime(),
  deletionScheduledAt: z.iso.datetime().nullable(),
  deletionExpired: z.boolean(),
  decisionToken: z.string().min(1)
});
