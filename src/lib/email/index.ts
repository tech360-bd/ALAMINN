/**
 * Email module barrel.
 */
export {
  sendConsentEmail,
  type SendEmailOptions,
} from "./sender";
export {
  sendEmail,
  sendEmail as sendEmailRouter,
  getEmailRouterTelemetry,
  clearEmailRouterMetrics,
  type EmailSendResult,
} from "./router";
export {
  resolveAllEmailProviderConfigs,
  invalidateEmailSettingsCache,
  maskEmailSecret,
  FREE_EMAIL_PROVIDERS,
  EMAIL_PROVIDER_MAP,
  DEFAULT_EMAIL_FALLBACK_ORDER,
  type EmailProviderId,
  type EmailStatus,
  type EmailProviderSpec,
  type ResolvedEmailProviderConfig,
} from "./providers";

export {
  sendTransactional,
  enqueueOutboundEmail,
  processOutboundEmailJobs,
  recoverExpiredEmailLeases,
  retryOutboundEmailJob,
  dropOutboundEmailJob,
  computeEmailBackoffMs,
  type OutboundEmailStatus,
  type EnqueueOutboundEmailInput,
} from "./queue";
