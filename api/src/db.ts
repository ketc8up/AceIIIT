import { PrismaClient } from '@prisma/client';

/**
 * The one Prisma client for the whole API. Separate `new PrismaClient()` calls each open
 * their own connection pool, so a cold serverless start paid for several database
 * handshakes. Cached on globalThis so dev reloads (tsx watch) reuse it too.
 */
const globalForPrisma = globalThis as unknown as { __acePrisma?: PrismaClient };

export const prisma: PrismaClient = globalForPrisma.__acePrisma ?? new PrismaClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.__acePrisma = prisma;
