import mongoose from 'mongoose';
import { env } from './env';
import { logger } from './logger';

export async function connectDB(): Promise<void> {
  // Reject query filters that reference fields not in the schema (blocks a class of injection bugs).
  mongoose.set('strictQuery', true);

  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
  mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));
  mongoose.connection.on('error', (err) => logger.error({ err }, 'MongoDB connection error'));

  await mongoose.connect(env.MONGODB_URI, {
    maxPoolSize: 20,
    serverSelectionTimeoutMS: 10_000,
    socketTimeoutMS: 45_000,
  });

  logger.info(`MongoDB connected (${mongoose.connection.name})`);
}

/**
 * Builds every declared index (unique constraints, TTL, text) before the app
 * accepts traffic. Call after all models have been imported.
 */
export async function ensureIndexes(): Promise<void> {
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  logger.info(`Indexes ready for ${Object.keys(mongoose.models).length} models`);
}

export async function disconnectDB(): Promise<void> {
  await mongoose.disconnect();
}
