import fs from 'node:fs';
import path from 'node:path';

const backend = path.resolve('../backend');
const app = fs.readFileSync(
    path.join(backend, 'src/app.js'),
    'utf8'
);

const imports = new Map();

for (const match of app.matchAll(
    /import\s+(\w+)\s+from\s+['"]([^'"]+)['"]/g
)) {
    imports.set(match[1], match[2]);
}

const routes = [];

for (const mount of app.matchAll(
    /app\.use\(\s*['"]([^'"]+)['"]\s*,\s*(\w+)/g
)) {
    const source = imports.get(mount[2]);

    if (!source || !source.startsWith('.')) continue;

    const file = path.resolve(backend, 'src', source);

    if (!fs.existsSync(file)) continue;

    const content = fs.readFileSync(file, 'utf8');

    for (const route of content.matchAll(
        /router\.(get|post|patch|put|delete)\s*\(\s*['"]([^'"]+)['"]/g
    )) {
        routes.push({
            method: route[1].toUpperCase(),
            path: (
                mount[1].replace(/^\/api/, '') +
                (route[2] === '/' ? '' : route[2])
            ) || '/'
        });
    }
}

let organizationField = null;

const authDirectory = path.join(backend, 'src/modules/auth');

for (const file of fs.readdirSync(authDirectory)) {
    if (!file.endsWith('.js')) continue;

    const source = fs.readFileSync(
        path.join(authDirectory, file), 'utf8'
    );

    const match = source.match(
        /loginSchema\s*=\s*z\.object\(\s*\{([\s\S]*?)\}\)/
    );

    if (!match) continue;

    organizationField = [
        'organizationSlug',
        'orgSlug',
        'organizationId',
        'organization',
        'slug'
    ].find(field =>
        new RegExp(`\\b${field}\\s*:`).test(match[1])
    ) || null;
}

const schema = fs.readFileSync(
    path.join(backend, 'prisma/schema.prisma'),
    'utf8'
);

const enums = {};

for (const match of schema.matchAll(
    /enum\s+(\w+)\s*\{([^}]+)\}/g
)) {
    enums[match[1]] = match[2]
        .split('\n')
        .map(line => line.trim().split(/\s+/)[0])
        .filter(value => /^[A-Z][A-Z0-9_]*$/.test(value));
}

fs.writeFileSync(
    'src/leaseloop/contract.json',
    JSON.stringify({
        routes,
        organizationField,
        enums
    }, null, 2)
);

console.log(`Discovered ${routes.length} backend routes`);
