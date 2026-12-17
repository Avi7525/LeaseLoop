const priorityLevels = {
    LOW: 1,
    MEDIUM: 2,
    HIGH: 3,
    EMERGENCY: 4
};

export function classifyPriority({
    title = '',
    description = '',
    category = 'GENERAL',
    priority
}) {
    const text = `${title} ${description}`.toLowerCase();

    const emergencyPatterns = [
        /\bfire\b/,
        /\bsmoke\b/,
        /\bgas leak\b/,
        /\bflooding\b/,
        /\belectrical sparks?\b/,
        /\bexposed live wires?\b/,
        /\bstructural collapse\b/,
        /\bcarbon monoxide\b/,
        /\bburst pipe\b/
    ];

    const highPatterns = [
        /\bwater leak\b/,
        /\bno water\b/,
        /\bpower outage\b/,
        /\bno electricity\b/,
        /\bbroken lock\b/,
        /\bsewage\b/,
        /\bno heating\b/,
        /\bno cooling\b/
    ];

    let detected = 'MEDIUM';

    if (emergencyPatterns.some(pattern => pattern.test(text))) {
        detected = 'EMERGENCY';

    } else if (
        highPatterns.some(pattern => pattern.test(text))
    ) {
        detected = 'HIGH';

    } else if (
        ['ELECTRICAL', 'SECURITY', 'STRUCTURAL']
            .includes(category)
    ) {
        detected = 'HIGH';

    } else if (
        ['CLEANING', 'PEST_CONTROL'].includes(category)
    ) {
        detected = 'LOW';
    }

    if (
        priority &&
        priorityLevels[priority] > priorityLevels[detected]
    ) {
        return priority;
    }

    return detected;
}

export const allowedTransitions = {
    OPEN: ['ASSIGNED', 'CANCELLED'],

    ASSIGNED: [
        'IN_PROGRESS',
        'ON_HOLD',
        'CANCELLED'
    ],

    IN_PROGRESS: [
        'ON_HOLD',
        'RESOLVED'
    ],

    ON_HOLD: [
        'IN_PROGRESS',
        'CANCELLED'
    ],

    RESOLVED: [
        'CLOSED',
        'IN_PROGRESS'
    ],

    CLOSED: [],

    CANCELLED: []
};

export function canTransition(currentStatus, nextStatus) {
    return (
        allowedTransitions[currentStatus] || []
    ).includes(nextStatus);
}
