import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';

export const hashPassword = async (password) => {
    return bcrypt.hash(password, 12);
};

export const comparePassword = async (password, hash) => {
    return bcrypt.compare(password, hash);
};

export const generateAccessToken = (user) => {
    if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
        throw new Error('JWT secret is missing or insecure');
    }

    return jwt.sign(
        {
            sub: user.id,
            role: user.role,
            organizationId: user.organizationId
        },
        process.env.JWT_SECRET,
        {
            expiresIn: '15m',
            algorithm: 'HS256',
            issuer: 'leaseloop',
            audience: 'leaseloop-api'
        }
    );
};

export const generateRefreshToken = () => {
    return crypto.randomBytes(48).toString('hex');
};

export const hashToken = (token) => {
    return crypto.createHash('sha256').update(token).digest('hex');
};

export const verifyAccessToken = (token) => {
    return jwt.verify(token, process.env.JWT_SECRET, {
        algorithms: ['HS256'],
        issuer: 'leaseloop',
        audience: 'leaseloop-api'
    });
};

export const sanitizeUser = (user) => {
    return {
        id: user.id,
        organizationId: user.organizationId,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        phone: user.phone,
        role: user.role,
        isActive: user.isActive
    };
};
