import { PlanType } from "../../database/prisma/generated/prisma/enums.js";
import { logger } from "../../config/logger.js";
import { prisma } from "../../config/prisma.js";
import { EmailService } from "../email/email.service.js";
import { PlanChecker } from "../subscriptions/plan-checker.service.js";

export type CashCloseMethodBreakdown = {
  method: string;
  label: string;
  totalIn: number;
  totalOut: number;
  net: number;
};

export type CashCloseReportData = {
  shopName: string;
  openedAt: Date;
  closedAt: Date;
  openedBy: string;
  closedBy?: string | null;
  openingAmount: number;
  totalIn: number;
  totalOut: number;
  closingAmount: number;
  countedAmount?: number | null;
  discrepancy?: number | null;
  transactionCount: number;
  note?: string | null;
  paymentMethodSummary: CashCloseMethodBreakdown[];
  salesCount: number;
  salesTotal: number;
  creditGranted: number;
  outOfStockCount: number;
  lowStockCount: number;
  stockAlerts: { name: string; quantity: number; alertThreshold: number }[];
};

const ELIGIBLE_PLANS: PlanType[] = [PlanType.PRO, PlanType.PREMIUM];

function escapeHtml(value: string | null | undefined): string {
  if (!value) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtMoney(amount: number): string {
  return `${Math.round(amount).toLocaleString("fr-FR").replace(/\u202f/g, " ")} FCFA`;
}

function fmtDateTime(d: Date): string {
  return d.toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function computeCashDiscrepancy(
  closingAmount: number,
  countedAmount?: number | null,
): number | null {
  if (countedAmount === undefined || countedAmount === null) return null;
  return Math.round((countedAmount - closingAmount) * 100) / 100;
}

export function buildCashCloseEmailTemplate(data: CashCloseReportData): {
  subject: string;
  text: string;
  html: string;
} {
  const dateStr = data.closedAt.toLocaleDateString("fr-FR");
  const hasCounted =
    data.countedAmount !== undefined &&
    data.countedAmount !== null &&
    data.discrepancy !== undefined &&
    data.discrepancy !== null;

  const discrepancy = data.discrepancy ?? 0;
  const discrepancyStatus = !hasCounted
    ? null
    : discrepancy === 0
      ? { label: "Caisse conforme (0 FCFA)", color: "#059669", bg: "#ecfdf5" }
      : discrepancy < 0
        ? {
            label: `Manque en caisse : ${fmtMoney(discrepancy)}`,
            color: "#dc2626",
            bg: "#fef2f2",
          }
        : {
            label: `Surplus en caisse : +${fmtMoney(discrepancy)}`,
            color: "#d97706",
            bg: "#fffbeb",
          };

  const subjectAlert =
    hasCounted && discrepancy < 0 ? " [Écart détecté]" : "";
  const subject = `Clôture de caisse · ${data.shopName} (${dateStr})${subjectAlert}`;

  const methodsText = data.paymentMethodSummary.length
    ? data.paymentMethodSummary
        .map((m) => `  - ${m.label} : +${fmtMoney(m.totalIn)}${m.totalOut > 0 ? ` / -${fmtMoney(m.totalOut)}` : ""}`)
        .join("\n")
    : "  - Aucun mouvement enregistré";

  const alertsText = data.stockAlerts.length
    ? data.stockAlerts
        .map(
          (a) =>
            `  - ${a.name} : ${a.quantity === 0 ? "Rupture (0)" : `${a.quantity} restant(s)`}`,
        )
        .join("\n")
    : "  - Aucune alerte stock";

  const text = [
    `RAPPORT DE CLÔTURE DE CAISSE — ${data.shopName}`,
    `Période : ${fmtDateTime(data.openedAt)} → ${fmtDateTime(data.closedAt)}`,
    `Ouverte par : ${data.openedBy}${data.closedBy ? ` · Clôturée par : ${data.closedBy}` : ""}`,
    "",
    `Fond d'ouverture : ${fmtMoney(data.openingAmount)}`,
    `Total entrées : +${fmtMoney(data.totalIn)}`,
    `Total sorties : -${fmtMoney(data.totalOut)}`,
    `Solde théorique : ${fmtMoney(data.closingAmount)}`,
    hasCounted ? `Montant compté : ${fmtMoney(data.countedAmount!)}` : null,
    discrepancyStatus ? `Contrôle : ${discrepancyStatus.label}` : null,
    "",
    "Ventilation par moyen de paiement :",
    methodsText,
    "",
    `Activité de la session : ${data.salesCount} vente(s) · CA ${fmtMoney(data.salesTotal)}${data.creditGranted > 0 ? ` · Créances accordées : ${fmtMoney(data.creditGranted)}` : ""}`,
    "",
    `Alertes stock (${data.outOfStockCount} rupture(s), ${data.lowStockCount} stock faible) :`,
    alertsText,
    data.note ? `\nNote de clôture : ${data.note}` : null,
  ]
    .filter((l) => l !== null)
    .join("\n");

  const methodRowsHtml = data.paymentMethodSummary.length
    ? data.paymentMethodSummary
        .map(
          (m) => `
          <tr>
            <td style="padding:8px 12px;border-bottom:1px solid #f1f5f9;font-size:13px;color:#0f172a">${escapeHtml(m.label)}</td>
            <td style="padding:8px 12px;border-bottom:1px solid #f1f5f9;font-size:13px;text-align:right;color:#059669;font-weight:600">+${fmtMoney(m.totalIn)}</td>
            <td style="padding:8px 12px;border-bottom:1px solid #f1f5f9;font-size:13px;text-align:right;color:#dc2626">${m.totalOut > 0 ? `-${fmtMoney(m.totalOut)}` : "—"}</td>
          </tr>`,
        )
        .join("")
    : `<tr><td colspan="3" style="padding:10px 12px;font-size:13px;color:#64748b">Aucun mouvement enregistré</td></tr>`;

  const stockAlertsHtml = data.stockAlerts.length
    ? data.stockAlerts
        .map(
          (a) =>
            `<li style="margin:4px 0;font-size:13px;color:#334155"><strong>${escapeHtml(a.name)}</strong> — ${a.quantity === 0 ? `<span style="color:#dc2626;font-weight:700">Rupture (0)</span>` : `<span style="color:#d97706;font-weight:600">${a.quantity} restant(s)</span>`}</li>`,
        )
        .join("")
    : `<p style="margin:0;font-size:13px;color:#059669">Aucune rupture ni alerte stock.</p>`;

  const html = `<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:24px;background:#f5f2ea;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0">
    <div style="background:#0d1b18;color:#ffffff;padding:22px 26px;border-bottom:4px solid #0b7a5a">
      <div style="font-size:11px;letter-spacing:1.2px;text-transform:uppercase;color:#6ee7b7;font-weight:700">Rapport de clôture de caisse</div>
      <div style="font-size:21px;font-weight:800;margin-top:4px">${escapeHtml(data.shopName)}</div>
      <div style="font-size:12.5px;color:#cbd5e1;margin-top:6px">
        ${fmtDateTime(data.openedAt)} → ${fmtDateTime(data.closedAt)}
        · Ouverte par ${escapeHtml(data.openedBy)}${data.closedBy ? ` · Clôturée par ${escapeHtml(data.closedBy)}` : ""}
      </div>
    </div>

    <div style="padding:22px 26px">
      ${
        discrepancyStatus
          ? `<div style="margin-bottom:18px;padding:12px 16px;border-radius:12px;background:${discrepancyStatus.bg};color:${discrepancyStatus.color};font-size:14px;font-weight:700;border:1px solid ${discrepancyStatus.color}33">
              ${escapeHtml(discrepancyStatus.label)} (Compté : ${fmtMoney(data.countedAmount!)})
            </div>`
          : ""
      }

      <table style="width:100%;border-collapse:collapse;margin-bottom:18px;background:#f8fafc;border-radius:12px;overflow:hidden">
        <tr>
          <td style="padding:10px 14px;font-size:13px;color:#64748b">Fond d'ouverture</td>
          <td style="padding:10px 14px;font-size:13px;text-align:right;font-weight:600">${fmtMoney(data.openingAmount)}</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;font-size:13px;color:#059669">Total entrées (${data.transactionCount} mouv.)</td>
          <td style="padding:10px 14px;font-size:13px;text-align:right;font-weight:700;color:#059669">+${fmtMoney(data.totalIn)}</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;font-size:13px;color:#dc2626">Total sorties</td>
          <td style="padding:10px 14px;font-size:13px;text-align:right;font-weight:700;color:#dc2626">-${fmtMoney(data.totalOut)}</td>
        </tr>
        <tr style="background:#0d1b18;color:#ffffff">
          <td style="padding:12px 14px;font-size:14px;font-weight:700">Solde final théorique</td>
          <td style="padding:12px 14px;font-size:17px;text-align:right;font-weight:800">${fmtMoney(data.closingAmount)}</td>
        </tr>
      </table>

      <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.8px;color:#64748b;font-weight:700;margin-bottom:8px">Ventilation par moyen de paiement</div>
      <table style="width:100%;border-collapse:collapse;margin-bottom:18px;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden">
        <thead>
          <tr style="background:#f8fafc">
            <th style="padding:8px 12px;text-align:left;font-size:11px;color:#64748b">Moyen</th>
            <th style="padding:8px 12px;text-align:right;font-size:11px;color:#64748b">Entrées</th>
            <th style="padding:8px 12px;text-align:right;font-size:11px;color:#64748b">Sorties</th>
          </tr>
        </thead>
        <tbody>${methodRowsHtml}</tbody>
      </table>

      <div style="margin-bottom:18px;padding:12px 14px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0;font-size:13px">
        <strong>Activité de la session :</strong> ${data.salesCount} vente(s) · CA <strong>${fmtMoney(data.salesTotal)}</strong>
        ${data.creditGranted > 0 ? ` · Créances accordées : <strong style="color:#d97706">${fmtMoney(data.creditGranted)}</strong>` : ""}
      </div>

      <div style="margin-bottom:14px">
        <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.8px;color:#64748b;font-weight:700;margin-bottom:6px">
          Alertes stock (${data.outOfStockCount} rupture(s) · ${data.lowStockCount} stock faible)
        </div>
        ${data.stockAlerts.length ? `<ul style="margin:0;padding-left:18px">${stockAlertsHtml}</ul>` : stockAlertsHtml}
      </div>

      ${data.note ? `<div style="margin-top:14px;padding:10px 14px;border-radius:10px;background:#fffbeb;border:1px solid #fde68a;font-size:12.5px;color:#78350f"><strong>Note :</strong> ${escapeHtml(data.note)}</div>` : ""}
    </div>

    <div style="padding:14px 26px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11.5px;color:#64748b">
      Envoyé automatiquement par <strong>Jokko Business</strong>. Vous pouvez désactiver cet e-mail dans <em>Paramètres</em>.
    </div>
  </div>
</body>
</html>`;

  return { subject, text, html };
}

/**
 * Envoie le rapport de clôture de caisse au propriétaire si et seulement si :
 * 1) Plan PRO ou PREMIUM (maîtrise des coûts e-mail)
 * 2) Option shop.cashCloseEmailEnabled activée
 * 3) Destinataire propriétaire vérifié (emailVerifiedAt != null)
 * Ne lève jamais d'exception vers l'appelant.
 */
export async function dispatchCashCloseEmailIfEligible(params: {
  shopId: number;
  ownerId: number;
  reportData: Omit<CashCloseReportData, "shopName">;
}): Promise<{ sent: boolean; reason?: string }> {
  try {
    const subscription = await PlanChecker.plan(params.shopId, params.ownerId);
    if (!ELIGIBLE_PLANS.includes(subscription.plan.code)) {
      return { sent: false, reason: "plan_not_eligible" };
    }

    const shop = await prisma.shop.findUnique({
      where: { id: params.shopId },
      select: {
        name: true,
        cashCloseEmailEnabled: true,
        users: {
          where: {
            role: "ADMIN",
            isActive: true,
            emailVerifiedAt: { not: null },
          },
          select: { email: true },
          orderBy: { id: "asc" },
          take: 1,
        },
      },
    });

    if (!shop) return { sent: false, reason: "shop_not_found" };
    if (!shop.cashCloseEmailEnabled) {
      return { sent: false, reason: "disabled_by_shop" };
    }

    const recipientEmail = shop.users[0]?.email;
    if (!recipientEmail) {
      return { sent: false, reason: "no_verified_owner_email" };
    }

    const { subject, text, html } = buildCashCloseEmailTemplate({
      ...params.reportData,
      shopName: shop.name,
    });

    await EmailService.send({
      to: recipientEmail,
      subject,
      text,
      html,
      category: "cash_close_report",
    });

    logger.info("📧 Rapport de clôture de caisse envoyé", {
      shopId: params.shopId,
      to: recipientEmail,
    });
    return { sent: true };
  } catch (error) {
    logger.warn("Impossible d'envoyer le rapport e-mail de clôture", {
      shopId: params.shopId,
      error: error instanceof Error ? error.message : "Erreur inconnue",
    });
    return { sent: false, reason: "send_error" };
  }
}
