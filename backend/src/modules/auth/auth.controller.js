import crypto from 'node:crypto';
import prisma from '../../config/database.js';

import {
    hashPassword,
    comparePassword,
    generateAccessToken,
    generateRefreshToken,
    hashToken,
    sanitizeUser
} from '../../utils/auth.js';

const createSession = async (user, db = prisma) => {
    const accessToken = generateAccessToken(user);
    const refreshToken = generateRefreshToken();

    await db.refreshToken.create({
        data: {
            userId: user.id,
            tokenHash: hashToken(refreshToken),
            expiresAt: new Date(Date.now() + 7 * 86400000)
        }
    });

    return {
        accessToken,
        refreshToken,
        expiresIn: 900
    };
};

export const register = async (req, res, next) => {
    try {
        const {
            organizationName,
            firstName,
            lastName,
            email,
            password
        } = req.body;

        const existing = await prisma.user.findUnique({
            where: { email }
        });

        if (existing) {
            return res.status(409).json({
                success: false,
                message: 'Email already registered'
            });
        }

        const slug = organizationName
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') +
            '-' + crypto.randomBytes(4).toString('hex');

        const passwordHash = await hashPassword(password);

        const result = await prisma.$transaction(async tx => {
            const organization = await tx.organization.create({
                data: {
                    name: organizationName,
                    slug,
                    email,
                    settings: { create: {} }
                }
            });

            const user = await tx.user.create({
                data: {
                    organizationId: organization.id,
                    firstName,
                    lastName,
                    email,
                    passwordHash,
                    role: 'ADMIN'
                }
            });

            const session = await createSession(user, tx);

            await tx.auditLog.create({
                data: {
                    organizationId: organization.id,
                    userId: user.id,
                    action: 'REGISTER',
                    entity: 'Organization',
                    entityId: organization.id
                }
            });

            return { organization, user, session };
        });

        res.status(201).json({
            success: true,
            message: 'Organization registered successfully',
            data: {
                organization: result.organization,
                user: sanitizeUser(result.user),
                ...result.session
            }
        });
    } catch (error) {
        if (error.code === 'P2002') {
            return res.status(409).json({
                success: false,
                message: 'Account already exists'
            });
        }
        next(error);
    }
};

export const login = async (req, res, next) => {
    try {
        const { email, password } = req.body;

        const user = await prisma.user.findUnique({
            where: { email },
            include: { organization: true }
        });

        if (!user || !user.isActive ||
            (user.organization && !user.organization.isActive)) {
            return res.status(401).json({
                success: false,
                message: 'Invalid email or password'
            });
        }

        const valid = await comparePassword(
            password,
            user.passwordHash
        );

        if (!valid) {
            return res.status(401).json({
                success: false,
                message: 'Invalid email or password'
            });
        }

        const session = await prisma.$transaction(async tx => {
            await tx.user.update({
                where: { id: user.id },
                data: { lastLoginAt: new Date() }
            });

            await tx.auditLog.create({
                data: {
                    organizationId: user.organizationId,
                    userId: user.id,
                    action: 'LOGIN',
                    entity: 'User',
                    entityId: user.id
                }
            });

            return createSession(user, tx);
        });

        res.json({
            success: true,
            message: 'Login successful',
            data: {
                user: sanitizeUser(user),
                ...session
            }
        });
    } catch (error) {
        next(error);
    }
};

export const getMe = async (req, res, next) => {
    try {
        const user = await prisma.user.findUnique({
            where: { id: req.user.id },
            include: {
                organization: true,
                tenant: true,
                owner: true,
                contractor: true
            }
        });

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        res.json({
            success: true,
            data: {
                ...sanitizeUser(user),
                organization: user.organization,
                tenant: user.tenant,
                owner: user.owner,
                contractor: user.contractor
            }
        });
    } catch (error) {
        next(error);
    }
};

export const refresh = async (req, res, next) => {
    try {
        const tokenHash = hashToken(req.body.refreshToken);

        const result = await prisma.$transaction(async tx => {
            const stored = await tx.refreshToken.findUnique({
                where: { tokenHash },
                include: {
                    user: {
                        include: { organization: true }
                    }
                }
            });

            if (!stored || stored.revokedAt ||
                stored.expiresAt <= new Date() ||
                !stored.user.isActive ||
                (stored.user.organization &&
                 !stored.user.organization.isActive)) {
                return null;
            }

            const claimed = await tx.refreshToken.updateMany({
                where: {
                    id: stored.id,
                    revokedAt: null,
                    expiresAt: { gt: new Date() }
                },
                data: { revokedAt: new Date() }
            });

            if (claimed.count !== 1) return null;

            return createSession(stored.user, tx);
        });

        if (!result) {
            return res.status(401).json({
                success: false,
                message: 'Invalid or expired refresh token'
            });
        }

        res.json({
            success: true,
            data: result
        });
    } catch (error) {
        next(error);
    }
};

export const logout = async (req, res, next) => {
    try {
        await prisma.refreshToken.updateMany({
            where: {
                tokenHash: hashToken(req.body.refreshToken),
                revokedAt: null
            },
            data: {
                revokedAt: new Date()
            }
        });

        res.json({
            success: true,
            message: 'Session logged out'
        });
    } catch (error) {
        next(error);
    }
};
