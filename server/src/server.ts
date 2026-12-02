import { createServer } from "node:http";
import { createApp } from "./app";
import { connectDB, disconnectDB, ensureIndexes } from "./config/db";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { startTrendingJob } from "./jobs/trending";
import { initSocket } from "./sockets";
import "./models";

async function main(): Promise<void> {
  await connectDB();
  await ensureIndexes();

  const app = createApp();
  const httpServer = createServer(app);
  // Slow-loris protection and sane keep-alive behind load balancers.
  httpServer.headersTimeout = 20_000;
  httpServer.requestTimeout = 5 * 60 * 1000; // long enough for video uploads
  httpServer.keepAliveTimeout = 65_000;

  const stopTrending = startTrendingJob();
  const socketServer = initSocket(httpServer);

  await new Promise<void>((resolve) => httpServer.listen(env.PORT, resolve));
  logger.info(
    `API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`,
  );
  if (!env.cloudinaryEnabled)
    logger.warn("Cloudinary is not configured - media uploads are disabled");
  if (!env.smtpEnabled)
    logger.warn(
      "SMTP is not configured - emails are printed to the log instead of sent",
    );

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`${signal} received - shutting down`);
    const force = setTimeout(() => {
      logger.error("Forced shutdown after timeout");
      process.exit(1);
    }, 10_000);
    force.unref();

    stopTrending();
    socketServer.stop(); // closes websocket connections so httpServer.close() can finish
    httpServer.close(async () => {
      await disconnectDB().catch(() => undefined);
      process.exit(0);
    });
    httpServer.closeIdleConnections();
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

process.on("unhandledRejection", (reason) => {
  logger.error({ err: reason }, "Unhandled promise rejection");
});
process.on("uncaughtException", (err) => {
  logger.fatal({ err }, "Uncaught exception - exiting");
  process.exit(1);
});

main().catch((err) => {
  logger.fatal({ err }, "Failed to start server");
  process.exit(1);
});
