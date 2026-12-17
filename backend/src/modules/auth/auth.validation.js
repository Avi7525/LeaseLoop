import { z } from 'zod';

export const loginSchema = z.object({
    email: z.string().trim().email().toLowerCase(),
    password: z.string().min(1).max(128)
});

export const registerSchema = z.object({
    organizationName: z.string().trim().min(2).max(100),
    firstName: z.string().trim().min(2).max(50),
    lastName: z.string().trim().min(1).max(50),
    email: z.string().trim().email().toLowerCase(),
    password: z.string()
        .min(8)
        .max(72)
        .refine(value => Buffer.byteLength(value, 'utf8') <= 72, {
            message: 'Password exceeds maximum byte length'
        })
        .regex(/[A-Z]/, 'One uppercase letter required')
        .regex(/[a-z]/, 'One lowercase letter required')
        .regex(/[0-9]/, 'One number required')
        .regex(/[^A-Za-z0-9]/, 'One special character required')
}).strict();

export const refreshSchema = z.object({
    refreshToken: z.string().min(32).max(256)
}).strict();
