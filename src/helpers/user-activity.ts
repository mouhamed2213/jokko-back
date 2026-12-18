import { logger } from "../config/logger.js";
import { prisma } from "../config/prisma.js";

export const ONLINE_WINDOW_MS = 5 * 60 * 1000;
const DEFAULT_PERSIST_THROTTLE_MS = 5 * 60 * 1000;
const MAX_TRACKED_ENTRIES = 2_000;
const EVICTION_AGE_MS = 15 * 60 * 1000;

export interface UserActivityTrackerOptions {
  persistThrottleMs?: number;
  now?: () => number;
  persist?: (userId: number, at: Date) => Promise<void>;
}

/**
 * Suit la présence réelle des utilisateurs authentifiés :
 * - En mémoire : horodatage exact de la dernière requête (pour "En ligne maintenant" < 5 min)
 * - En base (`User.lastActiveAt`) : écriture asynchrone limitée (throttled) à 1 fois
 *   toutes les 5 minutes max par utilisateur, sans jamais bloquer ni faire échouer une requête.
 */
export class UserActivityTracker {
  private readonly persistThrottleMs: number;
  private readonly now: () => number;
  private readonly persist: (userId: number, at: Date) => Promise<void>;

  private readonly lastSeenByUserId = new Map<number, number>();
  private readonly lastPersistedByUserId = new Map<number, number>();

  constructor(options: UserActivityTrackerOptions = {}) {
    this.persistThrottleMs =
      options.persistThrottleMs ?? DEFAULT_PERSIST_THROTTLE_MS;
    this.now = options.now ?? (() => Date.now());
    this.persist =
      options.persist ??
      (async (userId: number, at: Date) => {
        if (typeof prisma.user?.update !== "function") return;
        await prisma.user.update({
          where: { id: userId },
          data: { lastActiveAt: at },
          select: { id: true },
        });
      });
  }

  public touch(userId: number): void {
    if (!Number.isSafeInteger(userId) || userId <= 0) return;

    const currentNow = this.now();
    this.lastSeenByUserId.set(userId, currentNow);
    this.evictIfNeeded(currentNow);

    const lastPersisted = this.lastPersistedByUserId.get(userId);
    if (
      lastPersisted !== undefined &&
      currentNow - lastPersisted < this.persistThrottleMs
    ) {
      return;
    }

    this.lastPersistedByUserId.set(userId, currentNow);
    const at = new Date(currentNow);

    void this.persist(userId, at).catch((error) => {
      // Dégradation gracieuse : une erreur d'écriture ne doit jamais impacter l'utilisateur
      logger.warn("Impossible de mettre à jour User.lastActiveAt", {
        userId,
        error: error instanceof Error ? error.message : "Erreur inconnue",
      });
    });
  }

  public getRecentUserIds(windowMs: number = ONLINE_WINDOW_MS): Set<number> {
    const cutoff = this.now() - windowMs;
    const activeIds = new Set<number>();

    for (const [userId, lastSeen] of this.lastSeenByUserId.entries()) {
      if (lastSeen >= cutoff) {
        activeIds.add(userId);
      }
    }

    return activeIds;
  }

  public getOnlineCount(windowMs: number = ONLINE_WINDOW_MS): number {
    return this.getRecentUserIds(windowMs).size;
  }

  public clear(): void {
    this.lastSeenByUserId.clear();
    this.lastPersistedByUserId.clear();
  }

  private evictIfNeeded(currentNow: number): void {
    if (this.lastSeenByUserId.size <= MAX_TRACKED_ENTRIES) return;
    const cutoff = currentNow - EVICTION_AGE_MS;
    for (const [userId, lastSeen] of this.lastSeenByUserId.entries()) {
      if (lastSeen < cutoff) {
        this.lastSeenByUserId.delete(userId);
        this.lastPersistedByUserId.delete(userId);
      }
    }
  }
}

export const userActivityTracker = new UserActivityTracker();
