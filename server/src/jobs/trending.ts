import { logger } from "../config/logger";
import { Post } from "../models";

const INTERVAL_MS = 5 * 60 * 1000;
const WINDOW_DAYS = 7;

/**
 * Hacker-News style ranking:  score = engagement / (age_in_hours + 2) ^ 1.5
 * Comments, reposts and bookmarks weigh more than likes; views count on a log scale.
 * Runs entirely inside MongoDB as one update pipeline - no documents travel to Node.
 *
 * With several API instances, run this on one of them only (or move it to a cron job).
 */
export async function recomputeTrending(): Promise<void> {
  const since = new Date(Date.now() - WINDOW_DAYS * 24 * 3600 * 1000);

  await Post.updateMany(
    { status: "active", createdAt: { $gte: since } },
    [
      {
        $set: {
          trendingScore: {
            $divide: [
              {
                $add: [
                  "$likesCount",
                  { $multiply: ["$commentsCount", 2] },
                  { $multiply: ["$repostsCount", 3] },
                  { $multiply: ["$bookmarksCount", 1.5] },
                  { $multiply: [0.2, { $ln: { $add: ["$viewsCount", 1] } }] },
                ],
              },
              {
                $pow: [
                  {
                    $add: [
                      {
                        $divide: [
                          { $subtract: ["$$NOW", "$createdAt"] },
                          3_600_000,
                        ],
                      },
                      2,
                    ],
                  },
                  1.5,
                ],
              },
            ],
          },
        },
      },
    ],
    { updatePipeline: true },
  );

  // Posts that aged out of the window stop competing.
  await Post.updateMany(
    { createdAt: { $lt: since }, trendingScore: { $ne: 0 } },
    { $set: { trendingScore: 0 } },
  );
}

export function startTrendingJob(): () => void {
  let running = false;
  const tick = async () => {
    if (running) return; // never overlap two runs
    running = true;
    try {
      await recomputeTrending();
    } catch (err) {
      logger.error({ err }, "Trending recompute failed");
    } finally {
      running = false;
    }
  };

  void tick();
  const timer = setInterval(tick, INTERVAL_MS);
  timer.unref(); // don't keep the process alive just for this
  return () => clearInterval(timer);
}
