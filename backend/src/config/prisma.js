const { PrismaClient } = require('@prisma/client');
const { env } = require('./env');

const globalForPrisma = globalThis;
const prisma =
  globalForPrisma.__campuspassPrisma ||
  new PrismaClient({
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (env.NODE_ENV !== 'production') {
  globalForPrisma.__campuspassPrisma = prisma;
}

module.exports = { prisma };
