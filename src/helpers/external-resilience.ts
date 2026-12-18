import { logger } from "../config/logger.js";
import { ServiceUnavailableError } from "../utils/errors.js";

export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

export interface CircuitBreakerOptions {
  name: string;
  failureThreshold?: number;
  cooldownMs?: number;
  now?: () => number;
  unavailableMessage?: string;
}

export interface CircuitBreakerSnapshot {
  name: string;
  state: CircuitState;
  consecutiveFailures: number;
  nextAttemptAt: number | null;
}

/**
 * Empêche un appel vers un service externe (Mailtrap, R2, Supabase, etc.)
 * de bloquer indéfiniment une requête HTTP.
 */
export async function withTimeout<T>(
  operation: () => Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  if (timeoutMs <= 0) {
    return operation();
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(
            new ServiceUnavailableError(
              `Le service externe (${label}) met trop de temps à répondre.`,
              "EXTERNAL_SERVICE_TIMEOUT",
            ),
          );
        }, timeoutMs);
        if (typeof timer.unref === "function") {
          timer.unref();
        }
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/**
 * Coupe-circuit (Circuit Breaker) léger en mémoire pour isoler les pannes
 * de services externes :
 * - CLOSED    : fonctionnement normal.
 * - OPEN      : après N échecs consécutifs, rejette immédiatement (< 1 ms)
 *               avec HTTP 503 sans saturer ni ralentir l'application.
 * - HALF_OPEN : après le délai de refroidissement, laisse passer une requête
 *               de test pour rétablir automatiquement le service dès son retour.
 */
export class CircuitBreaker {
  private readonly name: string;
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly now: () => number;
  private readonly unavailableMessage: string;

  private state: CircuitState = "CLOSED";
  private consecutiveFailures = 0;
  private openedAt: number | null = null;
  private probeInFlight = false;

  constructor(options: CircuitBreakerOptions) {
    this.name = options.name;
    this.failureThreshold = options.failureThreshold ?? 3;
    this.cooldownMs = options.cooldownMs ?? 60_000;
    this.now = options.now ?? (() => Date.now());
    this.unavailableMessage =
      options.unavailableMessage ??
      `Le service externe (${options.name}) est temporairement indisponible. Réessayez dans quelques instants.`;
  }

  public getSnapshot(): CircuitBreakerSnapshot {
    const currentNow = this.now();
    let effectiveState = this.state;
    if (
      this.state === "OPEN" &&
      this.openedAt !== null &&
      currentNow - this.openedAt >= this.cooldownMs
    ) {
      effectiveState = "HALF_OPEN";
    }

    return {
      name: this.name,
      state: effectiveState,
      consecutiveFailures: this.consecutiveFailures,
      nextAttemptAt:
        this.state === "OPEN" && this.openedAt !== null
          ? this.openedAt + this.cooldownMs
          : null,
    };
  }

  public reset(): void {
    this.state = "CLOSED";
    this.consecutiveFailures = 0;
    this.openedAt = null;
    this.probeInFlight = false;
  }

  public async execute<T>(operation: () => Promise<T>): Promise<T> {
    const currentNow = this.now();

    if (this.state === "OPEN") {
      const elapsed = this.openedAt !== null ? currentNow - this.openedAt : 0;
      if (elapsed < this.cooldownMs) {
        throw new ServiceUnavailableError(
          this.unavailableMessage,
          "EXTERNAL_SERVICE_CIRCUIT_OPEN",
        );
      }

      if (this.probeInFlight) {
        throw new ServiceUnavailableError(
          this.unavailableMessage,
          "EXTERNAL_SERVICE_CIRCUIT_OPEN",
        );
      }

      this.state = "HALF_OPEN";
      this.probeInFlight = true;
    }

    try {
      const result = await operation();
      this.recordSuccess();
      return result;
    } catch (error) {
      this.recordFailure(error);
      throw error;
    }
  }

  private recordSuccess(): void {
    const wasDegraded = this.state !== "CLOSED" || this.consecutiveFailures > 0;
    this.state = "CLOSED";
    this.consecutiveFailures = 0;
    this.openedAt = null;
    this.probeInFlight = false;

    if (wasDegraded) {
      logger.info(`✅ Service externe rétabli (circuit CLOSED) : ${this.name}`);
    }
  }

  private recordFailure(error: unknown): void {
    this.probeInFlight = false;
    this.consecutiveFailures += 1;

    const shouldOpen =
      this.state === "HALF_OPEN" ||
      this.consecutiveFailures >= this.failureThreshold;

    if (shouldOpen) {
      const newlyOpened = this.state !== "OPEN";
      this.state = "OPEN";
      this.openedAt = this.now();

      if (newlyOpened) {
        logger.warn(
          `🔌 Coupe-circuit ouvert (OPEN ${Math.round(this.cooldownMs / 1000)}s) pour le service externe : ${this.name}`,
          {
            consecutiveFailures: this.consecutiveFailures,
            reason: error instanceof Error ? error.message : String(error),
          },
        );
      }
    }
  }
}

export const emailCircuitBreaker = new CircuitBreaker({
  name: "email",
  failureThreshold: 3,
  cooldownMs: 60_000,
  unavailableMessage:
    "Le service d'envoi d'e-mails est temporairement indisponible. Réessayez dans quelques instants.",
});

export const storageCircuitBreaker = new CircuitBreaker({
  name: "storage",
  failureThreshold: 3,
  cooldownMs: 45_000,
  unavailableMessage:
    "Le service de stockage de fichiers est temporairement indisponible. Vous pouvez continuer sans image et réessayer plus tard.",
});
