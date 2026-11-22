import { BadRequestError } from "../utils/errors.js";

/**
 * Version courante des Conditions Générales d'Utilisation et de la Politique de confidentialité.
 * À incrémenter (format YYYY-MM-DD) lors d'une modification substantielle des textes légaux.
 */
export const CURRENT_TERMS_VERSION = "2026-11-22";

export const DELETE_ACCOUNT_CONFIRMATION_WORD = "SUPPRIMER";

export function assertTermsAccepted(acceptedTerms: unknown): void {
  if (acceptedTerms !== true) {
    throw new BadRequestError(
      "Vous devez accepter les Conditions Générales d'Utilisation et la Politique de confidentialité.",
    );
  }
}

export function assertDeletionConfirmation(confirmation: unknown): void {
  if (
    typeof confirmation !== "string" ||
    confirmation.trim().toUpperCase() !== DELETE_ACCOUNT_CONFIRMATION_WORD
  ) {
    throw new BadRequestError(
      `Veuillez saisir "${DELETE_ACCOUNT_CONFIRMATION_WORD}" pour confirmer la suppression définitive.`,
    );
  }
}
