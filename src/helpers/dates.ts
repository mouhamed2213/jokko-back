import { addMonths } from "date-fns";

export type BillingCycleType = "MONTHLY" | "ANNUAL";

/** 2 mois offerts sur l'abonnement annuel : 10 mois payés pour 12 mois d'accès. */
export const ANNUAL_PRICE_MULTIPLIER = 10;
export const ANNUAL_BILLING_MONTHS = 12;

export const computePlanPrice = (
  monthlyPrice: number,
  billingCycle: BillingCycleType = "MONTHLY",
): number => {
  if (monthlyPrice <= 0) return 0;
  return billingCycle === "ANNUAL"
    ? monthlyPrice * ANNUAL_PRICE_MULTIPLIER
    : monthlyPrice;
};

export const dateManagement = (
  billingCycle: BillingCycleType = "MONTHLY",
  from: Date = new Date(),
) => {
  const startDate = from;
  const endTrialDate = new Date(startDate.getTime() + 14 * 24 * 60 * 60 * 1000);
  const monthsToAdd = billingCycle === "ANNUAL" ? ANNUAL_BILLING_MONTHS : 1;
  const endSubscriptionSate = addMonths(startDate, monthsToAdd);

  return {
    startDate,
    endSubscriptionSate,
    endTrialDate,
  };
};
