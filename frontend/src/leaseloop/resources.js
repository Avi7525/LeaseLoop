import contract from './contract.json';

export const routeExists = (method, path) =>
    contract.routes.some(route =>
        route.method === method && route.path === path
    );

export const choose = (method, ...paths) =>
    paths.find(path => routeExists(method, path)) || paths[0];

const staff = ['ADMIN', 'MANAGER'];
const all = ['ADMIN', 'MANAGER', 'OWNER', 'TENANT', 'CONTRACTOR'];

export const resources = [
    { id: 'overview', name: 'Overview', icon: '◈', roles: all },
    { id: 'properties', name: 'Properties', icon: '▥',
        path: '/properties', roles: [...staff, 'OWNER'] },
    { id: 'applications', name: 'Applications', icon: '▤',
        path: '/applications', roles: [...staff, 'TENANT'] },
    { id: 'leases', name: 'Leases', icon: '▧',
        path: '/leases', roles: [...staff, 'TENANT'] },
    { id: 'billing', name: 'Rent & billing', icon: '$',
        path: choose('GET', '/billing/invoices', '/invoices'),
        roles: [...staff, 'TENANT'] },
    { id: 'maintenance', name: 'Maintenance', icon: '⚒',
        path: '/maintenance', roles: [...staff, 'TENANT', 'CONTRACTOR'] },
    { id: 'contractorInvoices', name: 'Contractor invoices', icon: '▤',
        path: '/maintenance-invoices', roles: [...staff, 'CONTRACTOR'] },
    { id: 'expenses', name: 'Expenses', icon: '−',
        path: '/expenses', roles: [...staff, 'OWNER'] },
    { id: 'reports', name: 'Financial reports', icon: '▥',
        path: '/financial-reports', roles: [...staff, 'OWNER'] },
    { id: 'distributions', name: 'Distributions', icon: '↗',
        path: '/distributions', roles: ['ADMIN', 'OWNER'] },
    { id: 'analytics', name: 'Occupancy analytics', icon: '▦',
        path: '/analytics/occupancy', roles: [...staff, 'OWNER'] },
    { id: 'notifications', name: 'Notifications', icon: '●',
        path: '/notifications', roles: all }
];

const field = (name, type = 'text', options) => ({
    name, type, options
});

const action = (label, method, path, roles, fields = []) => ({
    label, method, path, roles, fields
});

const statuses = [
    'IN_PROGRESS', 'ON_HOLD', 'RESOLVED', 'CLOSED', 'CANCELLED'
];

const categories = contract.enums.MaintenanceCategory ||
    ['PLUMBING', 'ELECTRICAL', 'HVAC', 'APPLIANCE', 'OTHER'];

export const actions = {
    maintenance: [
        action('Create request', 'POST', '/maintenance', ['TENANT'], [
            field('unitId'),
            field('title'),
            field('description', 'textarea'),
            field('category', 'select', categories)
        ]),
        action('Assign contractor', 'PATCH', '/maintenance/:id/assign', staff, [
            field('contractorId'),
            field('estimatedCost', 'number')
        ]),
        action('Change priority', 'PATCH', '/maintenance/:id/priority', staff, [
            field('priority', 'select', ['LOW', 'MEDIUM', 'HIGH', 'EMERGENCY'])
        ]),
        action('Update status', 'PATCH', '/maintenance/:id/status',
            [...staff, 'CONTRACTOR'], [
                field('status', 'select', statuses),
                field('message', 'textarea')
            ]),
        action('Add comment', 'POST', '/maintenance/:id/updates',
            [...staff, 'TENANT', 'CONTRACTOR'], [
                field('message', 'textarea')
            ])
    ],

    contractorInvoices: [
        action('Submit invoice', 'POST', '/maintenance-invoices',
            ['CONTRACTOR'], [
                field('ticketId'),
                field('description', 'textarea'),
                field('amount', 'number')
            ]),
        action('Approve invoice', 'PATCH',
            '/maintenance-invoices/:id/approve', staff),
        action('Reject invoice', 'PATCH',
            '/maintenance-invoices/:id/reject', staff, [
                field('reason', 'textarea')
            ]),
        action('Record manual payment', 'POST',
            '/maintenance-invoices/:id/pay', staff, [
                field('confirmed', 'checkbox')
            ])
    ],

    expenses: [
        action('Record expense', 'POST', '/expenses', staff, [
            field('propertyId'),
            field('category', 'select',
                (contract.enums.ExpenseCategory || [
                    'UTILITIES', 'MAINTENANCE', 'INSURANCE', 'OTHER'
                ]).filter(value => value !== 'MANAGEMENT_FEE')),
            field('description', 'textarea'),
            field('amount', 'number'),
            field('expenseDate', 'date')
        ])
    ],

    reports: [
        action('Generate statement', 'POST',
            '/financial-reports/generate', staff, [
                field('propertyId'),
                field('period', 'month')
            ])
    ],

    distributions: [
        action('Generate distribution', 'POST',
            '/distributions/generate', ['ADMIN'], [
                field('ownerId'),
                field('period', 'month')
            ]),
        action('Approve distribution',
            routeExists('PATCH', '/distributions/:id/approve')
                ? 'PATCH' : 'POST',
            '/distributions/:id/approve', ['ADMIN']),
        action('Record manual payout', 'POST',
            '/distributions/:id/pay', ['ADMIN'], [
                field('confirmed', 'checkbox')
            ])
    ],

    leases: [
        action('Activate lease', 'POST', '/leases/:id/activate', staff),
        action('Propose renewal', 'POST',
            '/leases/:id/renewals', staff, [
                field('newStartDate', 'date'),
                field('newEndDate', 'date'),
                field('newRent', 'number')
            ]),
        action('Accept or reject renewal', 'PATCH',
            '/leases/:id/renewals/:renewalId/decision', ['TENANT'], [
                field('renewalId'),
                field('decision', 'select', ['ACCEPTED', 'REJECTED'])
            ]),
        action('Activate renewal', 'POST',
            '/leases/:id/renewals/:renewalId/activate', staff, [
                field('renewalId')
            ]),
        action('Schedule inspection', 'POST',
            '/leases/:id/inspections', staff, [
                field('scheduledAt', 'datetime-local'),
                field('inspector'),
                field('notes', 'textarea')
            ]),
        action('Record deposit receipt', 'POST',
            '/leases/:id/deposits/receive', staff, [
                field('confirmed', 'checkbox')
            ]),
        action('Settle move-out', 'POST',
            '/leases/:id/move-out', staff, [
                field('confirmed', 'checkbox')
            ])
    ],

    billing: [
        action('Open rent checkout', 'POST',
            choose('POST', '/payments/checkout', '/payments/create-checkout-session'),
            ['TENANT'], [
                field('invoiceId')
            ])
    ],

    notifications: [
        action('Mark all as read', 'PATCH',
            '/notifications/read-all', all),
        action('Mark as read', 'PATCH',
            '/notifications/:id/read', all)
    ]
};
