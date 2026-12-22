import { z } from 'zod';
import { contactPhone } from './account-management.js';
export const emailInput = z
  .email()
  .max(254)
  .transform((s) => s.toLowerCase());
export const newPassword = z.string().min(10).max(128);
/** The phone number an owner signs up and signs in with, as +country digits. */
export const loginPhone = contactPhone.refine((value) => value !== '', 'Enter a phone number');
export const loginInput = z
  .object({
    /** An email, or the phone number the owner signed up with. */
    email: z.union([emailInput, loginPhone]),
    password: z.string().min(1).max(128),
  })
  .strict();
export const merchantRegisterInput = z
  .object({
    name: z.string().trim().min(2).max(120),
    phone: loginPhone,
    /** Optional: used to recover the password and to send payment results. */
    email: emailInput.nullable().optional(),
    password: newPassword,
    locale: z.enum(['ar', 'en']),
  })
  .strict();
/** Owners who gave no email hold an address under ".invalid", which is never shown or mailed. */
export const deliverableEmail = (email: string | null | undefined) =>
  !!email && !email.endsWith('.invalid');
export const changePasswordInput = z
  .object({ currentPassword: z.string().min(1).max(128), password: newPassword })
  .strict();
export const resetRequestInput = z.object({ email: emailInput }).strict();
export const resetPasswordInput = z
  .object({ token: z.string().min(32).max(200), password: newPassword })
  .strict();
