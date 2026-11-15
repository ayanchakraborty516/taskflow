import prisma from '../src/database/prisma.client.js';

afterAll(async () => { await prisma.$disconnect(); });
