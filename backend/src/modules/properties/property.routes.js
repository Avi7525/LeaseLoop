import { Router } from 'express';

import {
    authenticate,
    authorize,
    requireOrganization
} from '../../middleware/auth.middleware.js';

import { validate } from '../../middleware/validate.middleware.js';
import { asyncHandler } from '../../utils/api.js';

import {
    propertySchema,
    propertyUpdateSchema,
    buildingSchema,
    unitSchema,
    unitUpdateSchema,
    ownerSchema,
    tenantSchema,
    contractorSchema
} from './property.validation.js';

import * as property from './property.controller.js';
import * as unit from './unit.controller.js';
import * as people from './people.controller.js';

const router = Router();

const admin = authorize('ADMIN');
const staff = authorize('ADMIN', 'MANAGER');

router.use(authenticate, requireOrganization);

router.post('/properties', admin, validate(propertySchema),
    asyncHandler(property.createProperty));

router.get('/properties', staff,
    asyncHandler(property.listProperties));

router.get('/properties/:id', staff,
    asyncHandler(property.getProperty));

router.patch('/properties/:id', admin,
    validate(propertyUpdateSchema),
    asyncHandler(property.updateProperty));

router.post('/buildings', staff, validate(buildingSchema),
    asyncHandler(unit.createBuilding));

router.get('/buildings', staff,
    asyncHandler(unit.listBuildings));

router.post('/units', staff, validate(unitSchema),
    asyncHandler(unit.createUnit));

router.get('/units', staff,
    asyncHandler(unit.listUnits));

router.get('/units/:id', staff,
    asyncHandler(unit.getUnit));

router.patch('/units/:id', staff, validate(unitUpdateSchema),
    asyncHandler(unit.updateUnit));

router.post('/owners', admin, validate(ownerSchema),
    asyncHandler(people.createOwner));

router.get('/owners', admin,
    asyncHandler(people.listOwners));

router.post('/tenants', admin, validate(tenantSchema),
    asyncHandler(people.createTenant));

router.get('/tenants', admin,
    asyncHandler(people.listTenants));

router.get('/tenants/:id', admin,
    asyncHandler(people.getTenant));

router.post('/contractors', admin, validate(contractorSchema),
    asyncHandler(people.createContractor));

router.get('/contractors', staff,
    asyncHandler(people.listContractors));

router.get('/users/managers', admin,
    asyncHandler(people.listManagers));

export default router;
