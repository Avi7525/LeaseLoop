import prisma from '../config/database.js';
import { verifyAccessToken } from '../utils/auth.js';

export const authenticate = async (req, res, next) => {
    const header = req.headers.authorization;

    if (!header || !header.startsWith('Bearer ')) {
        return res.status(401).json({
            success: false,
            message: 'Authentication required'
        });
    }

    let decoded;

    try {
        decoded = verifyAccessToken(header.split(' ')[1]);
    } catch {
        return res.status(401).json({
            success: false,
            message: 'Invalid or expired access token'
        });
    }

    try {
        const user = await prisma.user.findUnique({
            where: { id: decoded.sub },
            select: {
                id: true,
                organizationId: true,
                firstName: true,
                lastName: true,
                email: true,
                role: true,
                isActive: true,
                organization: {
                    select: {
                        isActive: true
                    }
                }
            }
        });

        if (!user || !user.isActive ||
            (user.organization && !user.organization.isActive)) {
            return res.status(401).json({
                success: false,
                message: 'Account unavailable'
            });
        }

        req.user = user;
        next();
    } catch (error) {
        next(error);
    }
};

export const authorize = (...roles) => {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({
                success: false,
                message: 'Authentication required'
            });
        }

        if (!roles.includes(req.user.role)) {
            return res.status(403).json({
                success: false,
                message: 'Insufficient permissions'
            });
        }

        next();
    };
};

export const requireOrganization = (req, res, next) => {
    if (!req.user?.organizationId) {
        return res.status(403).json({
            success: false,
            message: 'Organization access required'
        });
    }

    req.organizationId = req.user.organizationId;
    next();
};
