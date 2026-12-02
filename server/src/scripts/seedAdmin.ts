/**
 * Creates the first administrator (or promotes an existing account).
 *   1. set ADMIN_EMAIL, ADMIN_USERNAME, ADMIN_PASSWORD (and ADMIN_NAME) in server/.env
 *   2. npm run seed:admin
 * Then remove ADMIN_PASSWORD from .env and change the password after first login.
 */
import { connectDB, disconnectDB, ensureIndexes } from "../config/db";
import { env } from "../config/env";
import { logger } from "../config/logger";
import { User } from "../models";
import { passwordSchema } from "../validators/auth";
import { usernameSchema } from "../validators/common";

async function run(): Promise<void> {
  const {
    ADMIN_EMAIL: email,
    ADMIN_USERNAME,
    ADMIN_PASSWORD: password,
    ADMIN_NAME: name,
  } = env;
  if (!email || !ADMIN_USERNAME || !password) {
    throw new Error(
      "Set ADMIN_EMAIL, ADMIN_USERNAME and ADMIN_PASSWORD in server/.env first",
    );
  }

  const username = usernameSchema.safeParse(ADMIN_USERNAME);
  if (!username.success)
    throw new Error(`ADMIN_USERNAME: ${username.error.issues[0]?.message}`);
  const strong = passwordSchema.safeParse(password);
  if (!strong.success)
    throw new Error(`ADMIN_PASSWORD: ${strong.error.issues[0]?.message}`);

  await connectDB();
  await ensureIndexes();

  const existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) {
    if (existing.role === "admin") {
      logger.info(
        `${existing.email} is already an administrator - nothing to do`,
      );
    } else {
      existing.role = "admin";
      existing.emailVerified = true;
      await existing.save();
      logger.info(
        `Promoted existing account ${existing.email} to administrator`,
      );
    }
    return;
  }

  const admin = new User({
    name,
    username: username.data,
    email,
    password,
    role: "admin",
    emailVerified: true,
    isVerified: true,
  });
  await admin.save(); // the pre-save hook hashes the password
  logger.info(`Administrator created: ${admin.email} (@${admin.username})`);
}

run()
  .catch((err: unknown) => {
    logger.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => void disconnectDB().then(() => process.exit()));
