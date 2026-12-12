/**
 * Executive Overview aggregation.
 *
 * Every counter is read from persisted rows or from the same provider
 * resolvers the workspaces themselves use. Nothing is estimated, and a
 * counter that cannot be read is returned as `null` ("unavailable") rather
 * than as zero. Counters are gated by the permission that guards the page
 * owning the data, so a role never sees a number it could not open.
 *
 * This module never returns credentials, provider payloads or personal data.
 */
import { db } from "@/lib/db";
import { hasPermission, type Permission, type UserRole } from "@/lib/rbac";
import { resolveAllEmailProviderConfigs } from "@/lib/email/providers";
import { resolveAllSmsProviderConfigs } from "@/lib/sms/providers";
import { INTEGRATIONS, isConnectable } from "@/lib/integrations/registry";
import { readConnectionPublic } from "@/lib/integrations/store";
import { readBackupFreshness } from "@/lib/backup-status";
import { env } from "@/lib/env";
import { summarizeHealth } from "@/lib/command-center/metrics";
import { WORKFORCE_REGISTRY } from "@/lib/agent/workforce-registry";
import { PUBLIC_ARTICLE_WHERE } from "@/lib/journal/visibility";
import type { WorkspaceId } from "@/components/admin/workspaces";
import {
  attentionTone,
  type ExecutiveOverview,
  type OverviewAttentionItem,
  type OverviewMetric,
  type OverviewStatus,
  type OverviewTone,
  type OverviewWorkspace,
} from "@/lib/command-center/overview-types";

const WORKFORCE_WORKFLOWS = WORKFORCE_REGISTRY.map((agent) => agent.workflow);

const DAY_MS = 24 * 60 * 60 * 1000;

const OPEN_OPPORTUNITY_STAGES = [
  "new",
  "review-required",
  "qualified",
  "discovery-scheduled",
  "discovery-completed",
  "scope-required",
  "proposal-drafting",
  "proposal-sent",
  "negotiation",
  "approved",
  "in-progress",
];

const ACTIVE_AI_TASK_STATUSES = [
  "queued",
  "accepted",
  "researching",
  "processing",
  "quality-review",
  "safety-review",
];

const CLOSED_TASK_STATUSES = ["done", "cancelled"];

interface MetricSpec {
  key: string;
  label: string;
  perm: Permission;
  format?: "count" | "currency" | "text";
  currency?: string;
  tone: OverviewTone;
  hint?: string;
  href?: string;
  /** Used only to decide the workspace status; not returned to the client. */
  hidden?: boolean;
  run: () => Promise<number | string>;
}

interface WorkspaceSpec {
  id: WorkspaceId;
  /** Metric keys of which at least one must be non-zero for the workspace to count as configured. */
  configuredBy?: string[];
  notConfiguredNote?: string;
  /**
   * Metric keys of which at least one must be non-zero for a configured
   * workspace to count as verified. Without them the status is "unverified".
   */
  verifiedBy?: string[];
  metrics: MetricSpec[];
}

function buildSpecs(now: Date, userId: string): WorkspaceSpec[] {
  const dayAgo = new Date(now.getTime() - DAY_MS);
  const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
  const monthAgo = new Date(now.getTime() - 30 * DAY_MS);
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);

  const count = (fn: () => Promise<number>) => fn;

  // The registry is read once and shared by the three integration counters.
  let integrationRows: Promise<Awaited<ReturnType<typeof readConnectionPublic>>[]> | null = null;
  const readIntegrations = () => {
    integrationRows ??= Promise.all(
      INTEGRATIONS.filter((i) => isConnectable(i.mode)).map((i) => readConnectionPublic(i))
    );
    return integrationRows;
  };

  return [
    {
      id: "twin",
      metrics: [
        {
          key: "agentIdentities",
          label: "Active agent identities",
          perm: "ai_tasks.view",
          tone: "neutral",
          hint: "Agent identity records with status active.",
          href: "/admin/ai-agents",
          run: count(() => db.agentIdentity.count({ where: { status: "active" } })),
        },
        {
          key: "activeTasks",
          label: "Tasks in progress",
          perm: "ai_tasks.view",
          tone: "neutral",
          hint: "Queued, accepted, researching, processing or in review.",
          href: "/admin/ai-agents",
          run: count(() => db.aiTask.count({ where: { status: { in: ACTIVE_AI_TASK_STATUSES } } })),
        },
        {
          key: "awaitingApproval",
          label: "Awaiting approval",
          perm: "ai_tasks.view",
          tone: "action",
          hint: "Tasks that cannot continue until a reviewer decides.",
          href: "/admin/approvals",
          run: count(() => db.aiTask.count({ where: { status: "awaiting-approval" } })),
        },
        {
          key: "failedTasks",
          label: "Failed tasks",
          perm: "ai_tasks.view",
          tone: "attention",
          hint: "Tasks whose last run failed.",
          href: "/admin/ai-agents",
          run: count(() => db.aiTask.count({ where: { status: "failed" } })),
        },
        {
          key: "conversations",
          label: "Twin conversations",
          perm: "ai_tasks.view",
          tone: "neutral",
          hint: "Chat conversations with the agent.",
          href: "/admin/ai-chat",
          run: count(() => db.aiChatConversation.count()),
        },
        {
          key: "workforceAwaitingApproval",
          label: "Workforce awaiting approval",
          perm: "ai_tasks.view",
          tone: "action",
          hint: "Specialist tasks across the workforce waiting on a human decision.",
          href: "/admin/approvals",
          run: count(() =>
            db.aiTask.count({
              where: { status: "awaiting-approval", workflow: { in: WORKFORCE_WORKFLOWS } },
            })
          ),
        },
        {
          key: "executions24h",
          label: "Executions (24h)",
          perm: "ai_tasks.view",
          tone: "neutral",
          hint: "Agent executions started in the last 24 hours.",
          href: "/admin/ai-chat",
          run: count(() => db.agentExecution.count({ where: { createdAt: { gte: dayAgo } } })),
        },
      ],
    },
    {
      id: "inbox",
      metrics: [
        {
          key: "openConversations",
          label: "Open conversations",
          perm: "inquiries.view",
          tone: "neutral",
          hint: "Cross-channel threads that are unread, open, pending or escalated.",
          href: "/admin/inbox",
          run: count(() =>
            db.inboxConversation.count({
              where: { status: { in: ["unread", "open", "pending", "escalated"] } },
            })
          ),
        },
        {
          key: "unreadMessages",
          label: "Unread messages",
          perm: "inquiries.view",
          tone: "action",
          hint: "Unread count across cross-channel threads.",
          href: "/admin/inbox",
          run: async () => {
            const agg = await db.inboxConversation.aggregate({
              _sum: { unreadCount: true },
              where: { status: { not: "closed" } },
            });
            return agg._sum.unreadCount ?? 0;
          },
        },
        {
          key: "socialPending",
          label: "Social threads waiting",
          perm: "social.view",
          tone: "action",
          hint: "Social conversations that are unread, pending or escalated.",
          href: "/admin/social/inbox",
          run: count(() =>
            db.socialConversation.count({
              where: { status: { in: ["unread", "pending", "escalated"] } },
            })
          ),
        },
        {
          key: "supportOpen",
          label: "Live chat open",
          perm: "social.view",
          tone: "neutral",
          hint: "Website live-chat conversations that are open or pending.",
          href: "/admin/live-chat",
          run: count(() =>
            db.supportConversation.count({ where: { status: { in: ["open", "pending"] } } })
          ),
        },
        {
          key: "commentsPending",
          label: "Comments to moderate",
          perm: "website_comments.view",
          tone: "action",
          hint: "Website comments awaiting approval.",
          href: "/admin/website-comments",
          run: count(() => db.websiteComment.count({ where: { status: "pending" } })),
        },
      ],
    },
    {
      id: "social",
      configuredBy: ["accountsConnected"],
      notConfiguredNote: "No social account is connected.",
      metrics: [
        {
          key: "accountsConnected",
          label: "Connected accounts",
          perm: "social.view",
          tone: "neutral",
          hint: "Accounts whose status is connected.",
          href: "/admin/social/accounts",
          run: count(() => db.socialAccount.count({ where: { status: "connected" } })),
        },
        {
          key: "accountsAttention",
          label: "Accounts needing attention",
          perm: "social.view",
          tone: "attention",
          hint: "Accounts that are disconnected, expired or in error.",
          href: "/admin/social/accounts",
          run: count(() =>
            db.socialAccount.count({
              where: { status: { in: ["disconnected", "expired", "error"] } },
            })
          ),
        },
        {
          key: "approvalsPending",
          label: "Replies awaiting approval",
          perm: "social.view",
          tone: "action",
          hint: "AI reply decisions waiting for a reviewer.",
          href: "/admin/social/approvals",
          run: count(() => db.socialApproval.count({ where: { status: "pending" } })),
        },
        {
          key: "drafts",
          label: "Draft posts",
          perm: "social.view",
          tone: "neutral",
          hint: "Social content in draft.",
          href: "/admin/social/content",
          run: count(() => db.socialContent.count({ where: { status: "draft" } })),
        },
        {
          key: "scheduled",
          label: "Scheduled posts",
          perm: "social.view",
          tone: "neutral",
          hint: "Social content scheduled for publishing.",
          href: "/admin/social/content",
          run: count(() => db.socialContent.count({ where: { status: "scheduled" } })),
        },
        {
          key: "published30d",
          label: "Published (30d)",
          perm: "social.view",
          tone: "good",
          hint: "Social content marked published in the last 30 days.",
          href: "/admin/social/content",
          run: count(() =>
            db.socialContent.count({ where: { status: "published", updatedAt: { gte: monthAgo } } })
          ),
        },
        {
          key: "failedTargets",
          label: "Failed publishes",
          perm: "social.view",
          tone: "attention",
          hint: "Per-account publish attempts whose last try failed.",
          href: "/admin/social/content",
          run: count(() => db.socialContentTarget.count({ where: { status: "failed" } })),
        },
        {
          key: "autoReply",
          label: "Auto-reply",
          perm: "social.view",
          format: "text",
          tone: "neutral",
          hint: "Global switch enforced at the send boundary.",
          href: "/admin/communication-controls",
          run: async () => {
            const state = await db.socialAutomationState.findUnique({ where: { id: "global" } });
            return state?.engagementEnabled ? "On" : "Off";
          },
        },
      ],
    },
    {
      id: "email",
      configuredBy: ["providersConfigured"],
      verifiedBy: ["sentEver"],
      notConfiguredNote: "No email provider is configured; the queue cannot deliver.",
      metrics: [
        {
          key: "providersConfigured",
          label: "Providers available",
          perm: "email.send",
          tone: "neutral",
          hint: "Enabled providers the router may try, excluding the dev sink. Availability is not a delivery test.",
          href: "/admin/email",
          run: async () => {
            const { providers } = await resolveAllEmailProviderConfigs();
            return providers.filter(
              (p) => p.spec.id !== "dev-null" && p.enabled && p.configured
            ).length;
          },
        },
        {
          key: "queuePending",
          label: "Queued emails",
          perm: "email.send",
          tone: "neutral",
          hint: "Outbound jobs pending or currently sending.",
          href: "/admin/email",
          run: count(() =>
            db.outboundEmailJob.count({ where: { status: { in: ["pending", "sending"] } } })
          ),
        },
        {
          key: "queueDeadLetter",
          label: "Dead-letter jobs",
          perm: "email.send",
          tone: "attention",
          hint: "Jobs that exhausted their attempts and will not be retried.",
          href: "/admin/email",
          run: count(() => db.outboundEmailJob.count({ where: { status: "dead_letter" } })),
        },
        {
          key: "sent7d",
          label: "Sent (7d)",
          perm: "email.send",
          tone: "good",
          hint: "Outbound jobs handed to a transport in the last 7 days.",
          href: "/admin/email",
          run: count(() =>
            db.outboundEmailJob.count({ where: { status: "sent", sentAt: { gte: weekAgo } } })
          ),
        },
        {
          key: "sentEver",
          label: "Sent (all time)",
          perm: "email.send",
          tone: "good",
          hidden: true,
          run: count(() => db.outboundEmailJob.count({ where: { status: "sent" } })),
        },
        {
          key: "campaignsDraft",
          label: "Draft campaigns",
          perm: "newsletter.view",
          tone: "neutral",
          hint: "Email campaigns in draft.",
          href: "/admin/newsletter",
          run: count(() => db.emailCampaign.count({ where: { status: "draft" } })),
        },
        {
          key: "subscribersConfirmed",
          label: "Confirmed subscribers",
          perm: "newsletter.view",
          tone: "neutral",
          hint: "Newsletter subscribers with confirmed status.",
          href: "/admin/newsletter",
          run: count(() => db.newsletterSubscriber.count({ where: { status: "confirmed" } })),
        },
      ],
    },
    {
      id: "messaging",
      configuredBy: ["whatsappAccounts", "smsProvidersConfigured"],
      // A connected WhatsApp number is a verified connection. SMS has no
      // delivery log, so an SMS provider alone never counts as verified.
      verifiedBy: ["whatsappAccounts"],
      notConfiguredNote: "No WhatsApp number is connected and no SMS provider is available.",
      metrics: [
        {
          key: "whatsappAccounts",
          label: "WhatsApp numbers",
          perm: "whatsapp.view",
          tone: "neutral",
          hint: "WhatsApp accounts with status connected.",
          href: "/admin/whatsapp-ai",
          run: count(() =>
            db.socialAccount.count({ where: { platform: "whatsapp", status: "connected" } })
          ),
        },
        {
          key: "whatsappAttention",
          label: "WhatsApp needing attention",
          perm: "whatsapp.view",
          tone: "attention",
          hint: "WhatsApp accounts that are disconnected, expired or in error.",
          href: "/admin/whatsapp-ai",
          run: count(() =>
            db.socialAccount.count({
              where: {
                platform: "whatsapp",
                status: { in: ["disconnected", "expired", "error"] },
              },
            })
          ),
        },
        {
          key: "whatsappCloudApi",
          label: "Cloud API",
          perm: "whatsapp.view",
          format: "text",
          tone: "neutral",
          hint: "Whether the Meta Cloud API credentials for outbound sending are present.",
          href: "/admin/whatsapp-ai",
          run: async () => (env().whatsappApiConfigured ? "Configured" : "Not configured"),
        },
        {
          key: "smsProvidersConfigured",
          label: "SMS providers available",
          perm: "sms.send",
          tone: "neutral",
          hint: "Enabled providers the router may try, excluding the dev sink. A keyless free tier counts; no delivery is recorded.",
          href: "/admin/sms",
          run: async () => {
            const { providers } = await resolveAllSmsProviderConfigs();
            return providers.filter(
              (p) => p.spec.id !== "dev-null" && p.enabled && p.configured
            ).length;
          },
        },
      ],
    },
    {
      id: "crm",
      metrics: [
        {
          key: "contacts",
          label: "Contacts",
          perm: "contacts.view",
          tone: "neutral",
          hint: "Contact records.",
          href: "/admin/contacts",
          run: count(() => db.contact.count()),
        },
        {
          key: "newInquiries",
          label: "New inquiries",
          perm: "inquiries.view",
          tone: "action",
          hint: "Inquiries with status new.",
          href: "/admin/inquiries",
          run: count(() => db.inquiry.count({ where: { status: "new" } })),
        },
        {
          key: "openOpportunities",
          label: "Open opportunities",
          perm: "contacts.view",
          tone: "neutral",
          hint: "Opportunities not won, lost, on hold or archived.",
          href: "/admin/opportunities",
          run: count(() =>
            db.opportunity.count({ where: { stage: { in: OPEN_OPPORTUNITY_STAGES } } })
          ),
        },
        {
          key: "pipelineUsd",
          label: "Open pipeline (USD)",
          perm: "contacts.view",
          format: "currency",
          currency: "USD",
          tone: "neutral",
          hint: "Sum of estimated value of open opportunities in USD.",
          href: "/admin/opportunities",
          run: async () => {
            const grouped = await db.opportunity.groupBy({
              by: ["currency"],
              where: { stage: { in: OPEN_OPPORTUNITY_STAGES } },
              _sum: { value: true },
            });
            const usd = grouped.find((g) => g.currency === "USD");
            return usd?._sum.value ?? 0;
          },
        },
        {
          key: "meetingsUpcoming",
          label: "Upcoming meetings",
          perm: "meetings.view",
          tone: "neutral",
          hint: "Meeting requests from today onward that are not cancelled or completed.",
          href: "/admin/meetings",
          run: count(() =>
            db.meetingRequest.count({
              where: {
                requestedDate: { gte: startOfToday },
                status: { notIn: ["cancelled", "completed"] },
              },
            })
          ),
        },
      ],
    },
    {
      id: "content",
      metrics: [
        {
          key: "articlesPublished",
          label: "Published articles",
          perm: "articles.view",
          tone: "neutral",
          hint: "Published articles with Public visibility.",
          href: "/admin/journal?type=article",
          run: count(() => db.article.count({ where: { ...PUBLIC_ARTICLE_WHERE } })),
        },
        {
          key: "articlesInReview",
          label: "Articles in draft or review",
          perm: "articles.view",
          tone: "action",
          hint: "Articles not yet published.",
          href: "/admin/journal",
          run: count(() => db.article.count({ where: { status: { in: ["draft", "review"] } } })),
        },
        {
          key: "cmsDrafts",
          label: "CMS entries in draft",
          perm: "articles.view",
          tone: "action",
          hint: "Website CMS entries in draft or review.",
          href: "/admin/cms",
          run: count(() => db.cmsEntry.count({ where: { status: { in: ["draft", "review"] } } })),
        },
        {
          key: "caseStudies",
          label: "Case studies",
          perm: "case_studies.view",
          tone: "neutral",
          hint: "Case study records.",
          href: "/admin/case-studies",
          run: count(() => db.caseStudy.count()),
        },
        {
          key: "mediaAssets",
          label: "Media assets",
          perm: "resources.view",
          tone: "neutral",
          hint: "Files in the media library.",
          href: "/admin/media",
          run: count(() => db.mediaAsset.count()),
        },
      ],
    },
    {
      id: "campaigns",
      metrics: [
        {
          key: "activeCampaigns",
          label: "Active campaigns",
          perm: "social.view",
          tone: "neutral",
          hint: "Campaigns with status active.",
          href: "/admin/marketing",
          run: count(() => db.socialCampaign.count({ where: { status: "active" } })),
        },
        {
          key: "emailCampaigns",
          label: "Email campaigns",
          perm: "newsletter.view",
          tone: "neutral",
          hint: "Email campaign records.",
          href: "/admin/newsletter",
          run: count(() => db.emailCampaign.count()),
        },
        {
          key: "seoAudits",
          label: "SEO audits",
          perm: "articles.view",
          tone: "neutral",
          hint: "Stored SEO audit runs.",
          href: "/admin/seo-dashboard",
          run: count(() => db.seoAudit.count()),
        },
        {
          key: "aeoRuns",
          label: "AEO check runs",
          perm: "articles.view",
          tone: "neutral",
          hint: "Stored answer-engine citation checks.",
          href: "/admin/aeo",
          run: count(() => db.aeoCheckRun.count()),
        },
      ],
    },
    {
      id: "automation",
      metrics: [
        {
          key: "activeRules",
          label: "Active rules",
          perm: "contacts.view",
          tone: "neutral",
          hint: "Automation rules with status active.",
          href: "/admin/automation",
          run: count(() => db.automationRule.count({ where: { status: "active" } })),
        },
        {
          key: "activeSequences",
          label: "Active sequences",
          perm: "contacts.view",
          tone: "neutral",
          hint: "Email sequences with status active.",
          href: "/admin/automation",
          run: count(() => db.automationSequence.count({ where: { status: "active" } })),
        },
        {
          key: "runs7d",
          label: "Runs (7d)",
          perm: "contacts.view",
          tone: "neutral",
          hint: "Rule executions logged in the last 7 days.",
          href: "/admin/automation",
          run: count(() => db.automationRunLog.count({ where: { createdAt: { gte: weekAgo } } })),
        },
        {
          key: "runErrors7d",
          label: "Run errors (7d)",
          perm: "contacts.view",
          tone: "attention",
          hint: "Rule executions that ended in error in the last 7 days.",
          href: "/admin/automation",
          run: count(() =>
            db.automationRunLog.count({
              where: { status: "error", createdAt: { gte: weekAgo } },
            })
          ),
        },
      ],
    },
    {
      id: "projects",
      metrics: [
        {
          key: "activeProjects",
          label: "Active projects",
          perm: "projects.view",
          tone: "neutral",
          hint: "Projects in testing, connected or active.",
          href: "/admin/projects",
          run: count(() =>
            db.project.count({ where: { status: { in: ["in-testing", "connected", "active"] } } })
          ),
        },
        {
          key: "openTasks",
          label: "Open tasks",
          perm: "dashboard.view",
          tone: "neutral",
          hint: "Tasks that are open, in progress or overdue.",
          href: "/admin/tasks",
          run: count(() =>
            db.task.count({ where: { status: { in: ["open", "in-progress", "overdue"] } } })
          ),
        },
        {
          key: "tasksDue7d",
          label: "Due in 7 days",
          perm: "dashboard.view",
          tone: "neutral",
          hint: "Open tasks due within the next 7 days.",
          href: "/admin/tasks",
          run: count(() =>
            db.task.count({
              where: {
                dueDate: { gte: now, lte: new Date(now.getTime() + 7 * DAY_MS) },
                status: { notIn: CLOSED_TASK_STATUSES },
              },
            })
          ),
        },
        {
          key: "tasksOverdue",
          label: "Overdue tasks",
          perm: "dashboard.view",
          tone: "attention",
          hint: "Open tasks whose due date has passed.",
          href: "/admin/tasks",
          run: count(() =>
            db.task.count({
              where: { dueDate: { lt: now }, status: { notIn: CLOSED_TASK_STATUSES } },
            })
          ),
        },
      ],
    },
    {
      id: "analytics",
      metrics: [
        {
          key: "events24h",
          label: "Events (24h)",
          perm: "dashboard.view",
          tone: "neutral",
          hint: "Analytics events recorded in the last 24 hours.",
          href: "/admin/analytics",
          run: count(() => db.analyticsEvent.count({ where: { createdAt: { gte: dayAgo } } })),
        },
        {
          key: "events7d",
          label: "Events (7d)",
          perm: "dashboard.view",
          tone: "neutral",
          hint: "Analytics events recorded in the last 7 days.",
          href: "/admin/analytics",
          run: count(() => db.analyticsEvent.count({ where: { createdAt: { gte: weekAgo } } })),
        },
      ],
    },
    {
      id: "integrations",
      configuredBy: ["configured"],
      verifiedBy: ["testOk"],
      notConfiguredNote: "No integration has been configured yet.",
      metrics: [
        {
          key: "connectable",
          label: "Connectable integrations",
          perm: "integration_settings.view",
          tone: "neutral",
          hint: "Registry entries that accept credentials or a service address.",
          href: "/admin/integrations",
          run: async () => INTEGRATIONS.filter((i) => isConnectable(i.mode)).length,
        },
        {
          key: "configured",
          label: "Configured",
          perm: "integration_settings.view",
          tone: "neutral",
          hint: "Integrations with every required field filled.",
          href: "/admin/integrations",
          run: async () => {
            const rows = await readIntegrations();
            return rows.filter((r) => r.configured).length;
          },
        },
        {
          key: "enabled",
          label: "Enabled",
          perm: "integration_settings.view",
          tone: "neutral",
          hint: "Integrations switched on for use.",
          href: "/admin/integrations",
          run: async () => {
            const rows = await readIntegrations();
            return rows.filter((r) => r.enabled).length;
          },
        },
        {
          key: "testFailed",
          label: "Last test failed",
          perm: "integration_settings.view",
          tone: "attention",
          hint: "Integrations whose most recent connection test failed.",
          href: "/admin/integrations",
          run: async () => {
            const rows = await readIntegrations();
            return rows.filter((r) => r.lastTestOk === false).length;
          },
        },
        {
          key: "testOk",
          label: "Last test passed",
          perm: "integration_settings.view",
          tone: "good",
          hidden: true,
          run: async () => {
            const rows = await readIntegrations();
            return rows.filter((r) => r.lastTestOk === true).length;
          },
        },
      ],
    },
    {
      id: "governance",
      metrics: [
        {
          key: "aiApprovalsPending",
          label: "AI approvals open",
          perm: "ai_approvals.view",
          tone: "action",
          hint: "Approval records without a decision.",
          href: "/admin/approvals",
          run: count(() => db.aiApproval.count({ where: { decision: null } })),
        },
        {
          key: "socialApprovalsPending",
          label: "Social approvals open",
          perm: "social.view",
          tone: "action",
          hint: "Social reply decisions waiting for a reviewer.",
          href: "/admin/social/approvals",
          run: count(() => db.socialApproval.count({ where: { status: "pending" } })),
        },
        {
          key: "serviceReviewsPending",
          label: "Service reviews pending",
          perm: "service_reviews.view",
          tone: "action",
          hint: "Services waiting for an owner decision or a review.",
          href: "/admin/service-reviews",
          run: count(() =>
            db.serviceReview.count({
              where: { approvalStatus: { in: ["PENDING_OWNER_DECISION", "pending_review"] } },
            })
          ),
        },
        {
          key: "usersActive",
          label: "Active users",
          perm: "users.view",
          tone: "neutral",
          hint: "Admin accounts with status active.",
          href: "/admin/users",
          run: count(() => db.user.count({ where: { status: "active" } })),
        },
      ],
    },
    {
      id: "system",
      metrics: [
        {
          key: "health",
          label: "Recorded health",
          perm: "dashboard.view",
          format: "text",
          tone: "neutral",
          hint: "Most severe status among the latest 25 health records.",
          href: "/admin/audit-logs",
          run: async () => {
            const rows = await db.systemHealth.findMany({
              orderBy: { checkedAt: "desc" },
              take: 25,
              select: { status: true },
            });
            return summarizeHealth(rows).status;
          },
        },
        {
          key: "healthRecords24h",
          label: "Health records (24h)",
          perm: "dashboard.view",
          tone: "neutral",
          hint: "Health probes recorded in the last 24 hours.",
          href: "/admin/audit-logs",
          run: count(() => db.systemHealth.count({ where: { checkedAt: { gte: dayAgo } } })),
        },
        {
          key: "audit24h",
          label: "Audit entries (24h)",
          perm: "audit_logs.view",
          tone: "neutral",
          hint: "Audit log rows written in the last 24 hours.",
          href: "/admin/audit-logs",
          run: count(() => db.auditLog.count({ where: { createdAt: { gte: dayAgo } } })),
        },
        {
          key: "backup",
          label: "Scheduled backup",
          perm: "security_settings.view",
          format: "text",
          tone: "neutral",
          hint: "State of the last verified backup artifact.",
          href: "/admin/settings",
          run: async () => {
            const config = env();
            return readBackupFreshness({
              statusFile: config.backupStatusFile,
              maxAgeMs: config.backupMaxAgeHours * 3_600_000,
              now,
            }).state;
          },
        },
        {
          key: "notificationsUnread",
          label: "Unread notifications",
          perm: "dashboard.view",
          tone: "action",
          hint: "Notifications addressed to you or to all users that are unread.",
          href: "/admin/notifications",
          run: count(() =>
            db.notification.count({
              where: {
                OR: [{ userId }, { userId: null }],
                read: false,
              },
            })
          ),
        },
      ],
    },
  ];
}

function isNonZero(value: number | string | null): boolean {
  if (typeof value === "number") return value > 0;
  if (typeof value === "string") return value !== "" && value !== "0" && value !== "off";
  return false;
}

function describe(status: OverviewStatus, spec: WorkspaceSpec): string {
  switch (status) {
    case "restricted":
      return "Your role does not grant access to this workspace's data.";
    case "unavailable":
      return "The counters could not be read. Retry in a moment.";
    case "not_configured":
      return spec.notConfiguredNote ?? "No provider or account is configured.";
    case "unverified":
      return "A provider is available, but no verified connection, test or delivery is recorded.";
    case "empty":
      return "No records yet.";
    case "attention":
      return "Items are waiting for a decision or need attention.";
    default:
      return "Nothing needs attention.";
  }
}

/**
 * Run one workspace's counters for one role. Counters the role may not see
 * are omitted; a workspace with no permitted counter is reported as
 * restricted. Status precedence:
 * unavailable → not_configured → attention → unverified → empty → ok.
 */
async function evaluateWorkspace(spec: WorkspaceSpec, role: UserRole): Promise<OverviewWorkspace> {
  const allowed = spec.metrics.filter((m) => hasPermission(role, m.perm));
  if (allowed.length === 0) {
    return { id: spec.id, status: "restricted", note: describe("restricted", spec), metrics: [] };
  }

  const settled = await Promise.allSettled(allowed.map((m) => m.run()));
  const all: OverviewMetric[] = allowed.map((m, i) => {
    const result = settled[i];
    return {
      key: m.key,
      label: m.label,
      value: result.status === "fulfilled" ? result.value : null,
      format: m.format ?? "count",
      ...(m.currency ? { currency: m.currency } : {}),
      tone: m.tone,
      ...(m.hint ? { hint: m.hint } : {}),
      ...(m.href ? { href: m.href } : {}),
    };
  });
  // Hidden metrics decide the status; the client only receives the rest.
  const metrics = all.filter((m) => !allowed.find((s) => s.key === m.key)?.hidden);

  const failed = all.filter((m) => m.value === null).length;
  const attention = all.some((m) => attentionTone(m) !== null);
  const has = (key: string) => {
    const metric = all.find((m) => m.key === key);
    return metric ? isNonZero(metric.value) : false;
  };
  const configured = !spec.configuredBy || spec.configuredBy.some(has);
  const verified = !spec.verifiedBy || spec.verifiedBy.some(has);
  const anyNonZero = all.some((m) => isNonZero(m.value));

  let status: OverviewStatus;
  if (failed === all.length) status = "unavailable";
  else if (!configured) status = "not_configured";
  else if (attention) status = "attention";
  else if (!verified) status = "unverified";
  else if (!anyNonZero) status = "empty";
  else status = "ok";

  return { id: spec.id, status, note: describe(status, spec), metrics };
}

/**
 * Build the overview for one role. Counters the role may not see are omitted;
 * a workspace with no permitted counter is reported as restricted.
 */
export async function getExecutiveOverview(
  role: UserRole,
  userId: string,
  now: Date = new Date()
): Promise<ExecutiveOverview> {
  const specs = buildSpecs(now, userId);
  const workspaces = await Promise.all(specs.map((spec) => evaluateWorkspace(spec, role)));

  const attention: OverviewAttentionItem[] = [];
  for (const workspace of workspaces) {
    for (const metric of workspace.metrics) {
      const tone = attentionTone(metric);
      if (!tone) continue;
      attention.push({
        workspaceId: workspace.id,
        label: typeof metric.value === "string" ? `${metric.label}: ${metric.value}` : metric.label,
        count: typeof metric.value === "number" ? metric.value : 1,
        href: metric.href ?? "/admin",
        tone,
      });
    }
  }
  attention.sort((a, b) => (a.tone === b.tone ? b.count - a.count : a.tone === "attention" ? -1 : 1));

  return { generatedAt: now.toISOString(), workspaces, attention };
}

/**
 * The same counters for one workspace only, as a workspace page shows them.
 * Rejects when the id is not one of the fourteen reporting workspaces.
 */
export async function getWorkspaceOverview(
  role: UserRole,
  userId: string,
  workspaceId: WorkspaceId,
  now: Date = new Date()
): Promise<OverviewWorkspace> {
  const spec = buildSpecs(now, userId).find((s) => s.id === workspaceId);
  if (!spec) throw new Error(`Unknown workspace: ${workspaceId}`);
  return evaluateWorkspace(spec, role);
}
