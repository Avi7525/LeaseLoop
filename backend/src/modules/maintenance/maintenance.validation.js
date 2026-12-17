import { z } from 'zod';

export const maintenanceCategories = [
    'PLUMBING',
    'ELECTRICAL',
    'HVAC',
    'APPLIANCE',
    'STRUCTURAL',
    'SECURITY',
    'PEST_CONTROL',
    'CLEANING',
    'GENERAL',
    'OTHER'
];

export const createTicketSchema = z.object({
    unitId: z.string().uuid(),

    title: z.string()
        .trim()
        .min(5)
        .max(150),

    description: z.string()
        .trim()
        .min(10)
        .max(3000),

    category: z.enum(maintenanceCategories),

    priority: z.enum([
        'LOW',
        'MEDIUM',
        'HIGH',
        'EMERGENCY'
    ]).optional()

}).strict();

export const assignContractorSchema = z.object({
    contractorId: z.string().uuid(),

    estimatedCost: z.number()
        .finite()
        .min(0)
        .max(99999999)
        .multipleOf(0.01)
        .optional()

}).strict();

export const updateTicketStatusSchema = z.object({
    status: z.enum([
        'OPEN',
        'ASSIGNED',
        'IN_PROGRESS',
        'ON_HOLD',
        'RESOLVED',
        'CLOSED',
        'CANCELLED'
    ]),

    message: z.string()
        .trim()
        .min(3)
        .max(2000)

}).strict();

export const addTicketUpdateSchema = z.object({
    message: z.string()
        .trim()
        .min(3)
        .max(2000)

}).strict();

export const updatePrioritySchema = z.object({
    priority: z.enum([
        'LOW',
        'MEDIUM',
        'HIGH',
        'EMERGENCY'
    ])
}).strict();
