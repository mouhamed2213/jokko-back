import { MailtrapTransport } from "mailtrap";
import Nodemailer from "nodemailer";
import { env } from "../../config/env-config.js";
import { logger } from "../../config/logger.js";
import {
  emailCircuitBreaker,
  withTimeout,
} from "../../helpers/external-resilience.js";

const EMAIL_SEND_TIMEOUT_MS = 8_000;

type SendEmailInput = {
  to: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
  category: string;
};

let transport: ReturnType<typeof Nodemailer.createTransport> | null = null;

const getTransport = () => {
  if (!env.mail.token) {
    throw new Error("MAILTRAP_TOKEN n'est pas configuré");
  }
  if (!env.mail.fromEmail) {
    throw new Error("MAILTRAP_FROM_EMAIL n'est pas configuré");
  }
  if (!transport) {
    transport = Nodemailer.createTransport(
      MailtrapTransport({
        token: env.mail.token,
        sandbox: env.mode !== "production" ? true : false,
        testInboxId: env.mail.textInboxId,
      }),
    );
  }
  return transport;
};

export const EmailService = {
  send: async (input: SendEmailInput) => {
    try {
      const result = await emailCircuitBreaker.execute(() =>
        withTimeout(
          () =>
            getTransport().sendMail({
              from: {
                address: env.mail.fromEmail!,
                name: env.mail.fromName,
              },
              to: input.to,
              replyTo: input.replyTo,
              subject: input.subject,
              text: input.text,
              html: input.html,
              category: input.category,
            }),
          EMAIL_SEND_TIMEOUT_MS,
          "e-mail",
        ),
      );
      return result;
    } catch (error) {
      logger.error("Échec de l'envoi d'un email transactionnel", {
        category: input.category,
        circuitState: emailCircuitBreaker.getSnapshot().state,
        error: error instanceof Error ? error.message : "Erreur inconnue",
      });
      throw error;
    }
  },
};
