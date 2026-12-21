import env from '../../config/env.js';
import logger from '../../config/logger.js';
import { parseAllowedOrigins } from '../../config/cors.js';

/**
 * Escapes untrusted text before interpolating into HTML email templates.
 *
 * @param {string} value
 * @returns {string}
 */
export const escapeHtml = value => {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

/**
 * Resolves the canonical frontend base URL (prefers APP_BASE_URL, else first allowed origin).
 *
 * @returns {string}
 */
export const getClientBaseUrl = () => {
  if (env.APP_BASE_URL && env.APP_BASE_URL.trim()) {
    return env.APP_BASE_URL.trim().replace(/\/+$/, '');
  }
  const origins = parseAllowedOrigins(env.CLIENT_ORIGIN);
  return (origins[0] || 'http://localhost:5173').replace(/\/+$/, '');
};

/**
 * Mask an email address for privacy-safe logging.
 * Example: 'alice@example.com' -> 'a***e@example.com'
 *
 * @param {string} email
 * @returns {string}
 */
export const maskEmail = email => {
  if (!email || typeof email !== 'string') return '[REDACTED_EMAIL]';
  const parts = email.split('@');
  if (parts.length !== 2) return '[REDACTED_EMAIL]';
  const [local, domain] = parts;
  if (local.length <= 1) {
    return `*@${domain}`;
  }
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
};

/**
 * Constructs a secure password reset URL using strictly configured client origin.
 * Uses a URI fragment (#token=...) to ensure the token is never transmitted in
 * HTTP Referer headers or intermediate server access logs.
 *
 * @param {string} rawToken
 * @returns {string}
 */
export const buildResetPasswordUrl = rawToken => {
  const origin = getClientBaseUrl();
  return `${origin}/reset-password#token=${encodeURIComponent(rawToken)}`;
};

/**
 * Constructs a secure workspace invitation URL using strictly configured client origin.
 * Uses a URI fragment (#token=...) to ensure the token is never transmitted in
 * HTTP Referer headers or intermediate server access logs.
 *
 * @param {string} rawToken
 * @returns {string}
 */
export const buildInvitationUrl = rawToken => {
  const origin = getClientBaseUrl();
  return `${origin}/invitations#token=${encodeURIComponent(rawToken)}`;
};

/**
 * In-memory Mock Email Provider for development, testing, and CI.
 */
export class MockEmailProvider {
  constructor() {
    this.sentEmails = [];
  }

  async sendMail({ to, subject, text, html, metadata = {} }) {
    const record = {
      to,
      subject,
      text,
      html,
      metadata,
      sentAt: new Date(),
    };
    this.sentEmails.push(record);
    return {
      messageId: `mock-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    };
  }

  getSentEmails() {
    return [...this.sentEmails];
  }

  clearSentEmails() {
    this.sentEmails = [];
  }
}

/**
 * Transactional email provider using Resend's HTTP API via native fetch (zero dependencies).
 */
export class ResendEmailProvider {
  constructor({
    apiKey = env.RESEND_API_KEY,
    from = env.EMAIL_FROM,
    timeoutMs = 10000,
  } = {}) {
    this.apiKey = apiKey;
    this.from = from;
    this.timeoutMs = timeoutMs;
  }

  async sendMail({ to, subject, text, html }) {
    if (!this.apiKey || !this.from) {
      throw new Error(
        'PRODUCTION_EMAIL_PROVIDER_NOT_CONFIGURED: RESEND_API_KEY and EMAIL_FROM are required.'
      );
    }

    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.from,
        to: [to],
        subject,
        text,
        html,
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!response.ok) {
      const status = response.status;
      throw new Error(`EMAIL_DELIVERY_FAILED: Provider returned HTTP ${status}`);
    }

    const data = await response.json();
    return { messageId: data?.id || 'resend-ok' };
  }

  getSentEmails() {
    return [];
  }

  clearSentEmails() {}
}

/**
 * Production Email Provider Stub.
 * Enforces fail-closed behavior until transactional SMTP / API transport is provisioned.
 */
export class ProductionEmailProvider {
  async sendMail() {
    throw new Error(
      'PRODUCTION_EMAIL_PROVIDER_NOT_CONFIGURED: Transactional mail transport has not been provisioned.'
    );
  }

  getSentEmails() {
    return [];
  }

  clearSentEmails() {}
}

/**
 * Email Service coordinating post-commit ephemeral dispatch of authentication emails.
 */
export class EmailService {
  constructor(provider = null) {
    if (provider) {
      this.provider = provider;
    } else if (env.EMAIL_PROVIDER === 'resend' && env.RESEND_API_KEY && env.EMAIL_FROM) {
      this.provider = new ResendEmailProvider();
    } else if (env.NODE_ENV === 'production') {
      this.provider = new ProductionEmailProvider();
    } else {
      this.provider = new MockEmailProvider();
    }
  }

  /**
   * Dispatches a password reset email to the recipient.
   *
   * @param {Object} params - { to, rawToken }
   * @returns {Promise<Object>}
   */
  async sendPasswordResetEmail({ to, rawToken }) {
    if (env.NODE_ENV === 'production' && this.provider instanceof MockEmailProvider) {
      throw new Error(
        'PRODUCTION_EMAIL_PROVIDER_NOT_CONFIGURED: MockEmailProvider cannot be used in production.'
      );
    }

    const resetLink = buildResetPasswordUrl(rawToken);
    const safeResetLink = escapeHtml(resetLink);
    const maskedRecipient = maskEmail(to);

    logger.info(
      { recipient: maskedRecipient },
      'Dispatching password reset email to recipient'
    );

    return this.provider.sendMail({
      to,
      subject: 'Reset your TaskFlow password',
      text: `You requested a password reset for your TaskFlow account. Use the following link to reset your password within 15 minutes:\n\n${resetLink}\n\nIf you did not request this, you can safely ignore this email.`,
      html: `<p>You requested a password reset for your TaskFlow account.</p><p><a href="${safeResetLink}">Click here to reset your password</a></p><p>This link is valid for 15 minutes. If you did not request this, you can safely ignore this email.</p>`,
      metadata: {
        type: 'PASSWORD_RESET',
        rawToken,
        resetLink,
      },
    });
  }

  /**
   * Dispatches a workspace invitation email to the recipient.
   *
   * @param {Object} params - { to, workspaceName, inviterName, role, rawToken }
   * @returns {Promise<Object>}
   */
  async sendWorkspaceInvitationEmail({ to, workspaceName, inviterName, role, rawToken }) {
    if (env.NODE_ENV === 'production' && this.provider instanceof MockEmailProvider) {
      throw new Error(
        'PRODUCTION_EMAIL_PROVIDER_NOT_CONFIGURED: MockEmailProvider cannot be used in production.'
      );
    }

    const inviteLink = buildInvitationUrl(rawToken);
    const safeInviteLink = escapeHtml(inviteLink);
    const safeInviterName = escapeHtml(inviterName);
    const safeWorkspaceName = escapeHtml(workspaceName);
    const safeRole = escapeHtml(role);
    const maskedRecipient = maskEmail(to);

    logger.info(
      { recipient: maskedRecipient, role, workspaceName },
      'Dispatching workspace invitation email to recipient'
    );

    return this.provider.sendMail({
      to,
      subject: `You've been invited to join ${workspaceName} on TaskFlow`,
      text: `You have been invited by ${inviterName} to join the workspace "${workspaceName}" as a ${role}.\n\nAccept your invitation here:\n${inviteLink}\n\nThis invitation expires in 7 days. If you do not have an account, please register with this email address to accept.`,
      html: `<p>You have been invited by <strong>${safeInviterName}</strong> to join the workspace <strong>${safeWorkspaceName}</strong> as a <strong>${safeRole}</strong>.</p><p><a href="${safeInviteLink}">Click here to accept your invitation</a></p><p>This invitation expires in 7 days.</p>`,
      metadata: {
        type: 'WORKSPACE_INVITATION',
        rawToken,
        inviteLink,
        role,
        workspaceName,
      },
    });
  }

  getSentEmails() {
    return this.provider.getSentEmails ? this.provider.getSentEmails() : [];
  }

  clearSentEmails() {
    if (this.provider.clearSentEmails) {
      this.provider.clearSentEmails();
    }
  }
}

export const emailService = new EmailService();
export default emailService;
