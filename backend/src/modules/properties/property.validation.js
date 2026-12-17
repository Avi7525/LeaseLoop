import { z } from 'zod';

const money = z.coerce.number().finite().min(0).max(9999999999);

export const propertySchema = z.object({
    ownerId: z.string().uuid(),
    managerId: z.string().uuid().nullable().optional(),
    name: z.string().trim().min(2).max(150),
    description: z.string().max(2000).optional(),
    address: z.string().trim().min(3).max(300),
    city: z.string().trim().min(2).max(100),
    state: z.string().trim().min(2).max(100),
    postalCode: z.string().trim().min(3).max(20),
    country: z.string().length(2).default('US'),
    propertyType: z.enum([
        'APARTMENT',
        'RESIDENTIAL',
        'COMMERCIAL',
        'MIXED_USE',
        'OTHER'
    ]),
    purchasePrice: money.optional()
}).strict();

export const propertyUpdateSchema = propertySchema.partial().extend({
    isActive: z.boolean().optional()
}).strict();

export const buildingSchema = z.object({
    propertyId: z.string().uuid(),
    name: z.string().trim().min(1).max(100),
    floors: z.coerce.number().int().min(1).max(200).default(1)
}).strict();

export const unitSchema = z.object({
    buildingId: z.string().uuid(),
    unitNumber: z.string().trim().min(1).max(30),
    bedrooms: z.coerce.number().int().min(0).max(30).default(1),
    bathrooms: z.coerce.number().min(0.5).max(30).default(1),
    squareFeet: z.coerce.number().int().positive().optional(),
    monthlyRent: money,
    deposit: money.default(0),
    description: z.string().max(2000).optional()
}).strict();

export const unitUpdateSchema = unitSchema
    .omit({ buildingId: true })
    .partial()
    .strict();

export const ownerSchema = z.object({
    name: z.string().trim().min(2).max(150),
    email: z.string().trim().email().toLowerCase(),
    phone: z.string().max(30).optional()
}).strict();

export const tenantSchema = z.object({
    firstName: z.string().trim().min(1).max(50),
    lastName: z.string().trim().min(1).max(50),
    email: z.string().trim().email().toLowerCase(),
    phone: z.string().max(30).optional(),
    emergencyContact: z.string().max(200).optional()
}).strict();

export const contractorSchema = z.object({
    name: z.string().trim().min(2).max(150),
    email: z.string().trim().email().toLowerCase(),
    phone: z.string().max(30).optional(),
    specialty: z.string().trim().min(2).max(100)
}).strict();
