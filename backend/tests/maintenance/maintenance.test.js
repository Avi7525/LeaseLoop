import { describe, it, expect } from 'vitest';

import {
    classifyPriority,
    canTransition
} from '../../src/modules/maintenance/maintenance.utils.js';

describe('Maintenance priority classification', () => {

    const cases = [
        ['Fire in kitchen', 'GENERAL', 'EMERGENCY'],
        ['Gas leak detected', 'GENERAL', 'EMERGENCY'],
        ['Apartment flooding', 'PLUMBING', 'EMERGENCY'],
        ['Burst pipe', 'PLUMBING', 'EMERGENCY'],
        ['Electrical sparks', 'ELECTRICAL', 'EMERGENCY'],
        ['Carbon monoxide alarm', 'GENERAL', 'EMERGENCY'],
        ['Water leak', 'PLUMBING', 'HIGH'],
        ['Power outage', 'ELECTRICAL', 'HIGH'],
        ['Broken lock', 'SECURITY', 'HIGH'],
        ['No heating', 'HVAC', 'HIGH'],
        ['No cooling', 'HVAC', 'HIGH'],
        ['Electrical repair', 'ELECTRICAL', 'HIGH'],
        ['Security repair', 'SECURITY', 'HIGH'],
        ['Wall damage', 'STRUCTURAL', 'HIGH'],
        ['Washing machine repair', 'APPLIANCE', 'MEDIUM'],
        ['Door adjustment', 'GENERAL', 'MEDIUM'],
        ['Routine cleaning', 'CLEANING', 'LOW'],
        ['Routine pest treatment', 'PEST_CONTROL', 'LOW']
    ];

    it.each(cases)(
        '%s should receive %s category priority %s',
        (title, category, expected) => {
            expect(
                classifyPriority({ title, category })
            ).toBe(expected);
        }
    );

    it('allows tenant to increase priority', () => {
        expect(classifyPriority({
            title: 'General repair',
            category: 'GENERAL',
            priority: 'HIGH'
        })).toBe('HIGH');
    });

    it('prevents lowering emergency priority', () => {
        expect(classifyPriority({
            title: 'Gas leak',
            category: 'GENERAL',
            priority: 'LOW'
        })).toBe('EMERGENCY');
    });

    it('supports case insensitive classification', () => {
        expect(classifyPriority({
            title: 'GAS LEAK'
        })).toBe('EMERGENCY');
    });

    it('checks the description', () => {
        expect(classifyPriority({
            title: 'Kitchen problem',
            description: 'There is a burst pipe'
        })).toBe('EMERGENCY');
    });
});

describe('Maintenance status transitions', () => {

    const cases = [
        ['OPEN', 'ASSIGNED', true],
        ['OPEN', 'CANCELLED', true],
        ['OPEN', 'RESOLVED', false],
        ['ASSIGNED', 'IN_PROGRESS', true],
        ['ASSIGNED', 'ON_HOLD', true],
        ['IN_PROGRESS', 'RESOLVED', true],
        ['IN_PROGRESS', 'ON_HOLD', true],
        ['ON_HOLD', 'IN_PROGRESS', true],
        ['RESOLVED', 'CLOSED', true],
        ['RESOLVED', 'IN_PROGRESS', true],
        ['CLOSED', 'OPEN', false],
        ['CANCELLED', 'ASSIGNED', false],
        ['OPEN', 'OPEN', false],
        ['UNKNOWN', 'OPEN', false]
    ];

    it.each(cases)(
        '%s to %s should be %s',
        (current, next, expected) => {
            expect(
                canTransition(current, next)
            ).toBe(expected);
        }
    );
});
