import { app } from "./app.js";
import { env } from "./config/env-config.js";
import { logger } from "./config/logger.js";
import { captureServerException, initSentry } from "./config/sentry.js";
import { SubscriptionLifecycleService } from "./modules/subscriptions/subscription-lifecycle.service.js";
import { ShopDeletionService } from "./modules/shops/shop-deletion.service.js";

initSentry();

process.on("unhandledRejection", (reason) => {
  logger.error("Unhandled Promise Rejection", {
    error: reason instanceof Error ? reason.stack : String(reason),
  });
  captureServerException(reason);
});

process.on("uncaughtException", (error) => {
  logger.error("Uncaught Exception", { error: error.stack || error.message });
  captureServerException(error);
});

const runSubscriptionExpirationJob = () => {
  SubscriptionLifecycleService.processExpiredSubscriptions()
    .then(({ checked, downgraded }) => {
      if (downgraded > 0) {
        logger.info(
          `Subscription expiration job: ${downgraded}/${checked} boutique(s) rétrogradée(s) vers Essentielle.`,
        );
      }
    })
    .catch((error) => logger.error("Subscription expiration job failed", error));
};

const runShopDeletionPurgeJob = () => {
  ShopDeletionService.processScheduledDeletions()
    .then(({ checked, purged }) => {
      if (purged > 0) {
        logger.info(
          `Shop deletion purge job: ${purged}/${checked} boutique(s) purgée(s) définitivement.`,
        );
      }
    })
    .catch((error) => logger.error("Shop deletion purge job failed", error));
};

// Protection cluster : n'exécute les tâches planifiées que sur l'instance principale (instance 0 sous PM2)
const isPrimaryWorker =
  !process.env.NODE_APP_INSTANCE || process.env.NODE_APP_INSTANCE === "0";

if (isPrimaryWorker) {
  runSubscriptionExpirationJob();
  setInterval(runSubscriptionExpirationJob, 15 * 60 * 1000);

  runShopDeletionPurgeJob();
  setInterval(runShopDeletionPurgeJob, 6 * 60 * 60 * 1000);
}

app.listen(env.port, () => {
  logger.info(`✅ Jokko Business API démarrée sur ${env.server}:${env.port}`);
  logger.info(`🌍 Environnement : ${env.mode}`);
});
