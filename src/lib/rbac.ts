/**
 * RBAC — Role-Based Access Control
 * --------------------------------
 * Server-side, source-of-truth permission matrix for the Alaminn.info
 * Command Center. Frontend role state is NEVER trusted — every API
 * route must call `requirePermission()` (or `requireRole()`) to
 * validate the signed session cookie before any privileged action.
 *
 * SECURITY: This file is the single source of truth. Do not duplicate
 * role logic on the client.
 */
import { NextResponse } from "next/server";

export type UserRole =
  | "SUPER_ADMIN"
  | "OWNER"
  | "COMMUNITY_MEMBER"
  | "EXECUTIVE_ASSISTANT"
  | "CRM_MANAGER"
  | "PARTNERSHIP_MANAGER"
  | "CONTENT_MANAGER"
  | "MARKETING_MANAGER"
  | "PROJECT_MANAGER"
  | "AI_REVIEWER"
  | "SECURITY_AUDITOR"
  | "VIEWER";

export const ALL_ROLES: UserRole[] = [
  "SUPER_ADMIN",
  "OWNER",
  "COMMUNITY_MEMBER",
  "EXECUTIVE_ASSISTANT",
  "CRM_MANAGER",
  "PARTNERSHIP_MANAGER",
  "CONTENT_MANAGER",
  "MARKETING_MANAGER",
  "PROJECT_MANAGER",
  "AI_REVIEWER",
  "SECURITY_AUDITOR",
  "VIEWER",
];

/**
 * Permission strings are namespaced `<resource>.<action>`.
 */
export type Permission =
  // Dashboard / overview
  | "dashboard.view"
  // CRM
  | "contacts.view"
  | "contacts.create"
  | "contacts.update"
  | "contacts.delete"
  | "contacts.export"
  | "inquiries.view"
  | "inquiries.create"
  | "inquiries.update"
  | "inquiries.delete"
  | "inquiries.export"
  | "opportunities.view"
  | "opportunities.create"
  | "opportunities.update"
  | "opportunities.delete"
  | "opportunities.export"
  // Meetings
  | "meetings.view"
  | "meetings.update"
  | "meetings.delete"
  // AI Workspace
  | "ai_tasks.view"
  | "ai_tasks.create"
  | "ai_tasks.update"
  | "ai_tasks.delete"
  | "ai_approvals.view"
  | "ai_approvals.decide"
  // Content
  | "articles.view"
  | "articles.create"
  | "articles.update"
  | "articles.publish"
  | "articles.delete"
  | "resources.view"
  | "resources.create"
  | "resources.update"
  | "resources.delete"
  | "projects.view"
  | "projects.create"
  | "projects.update"
  | "projects.delete"
  | "case_studies.view"
  | "case_studies.create"
  | "case_studies.update"
  | "case_studies.delete"
  // LinkedIn endorsements (public credibility content)
  | "endorsements.view"
  | "endorsements.update"
  | "impact_records.view"
  | "impact_records.create"
  | "impact_records.update"
  | "impact_records.delete"
  // Newsletter
  | "newsletter.view"
  | "newsletter.export"
  | "newsletter.send"
  // Email (free provider failover loop)
  | "email.send"
  // Partnerships / referrals
  | "partnerships.view"
  | "partnerships.update"
  | "student_referrals.view"
  | "student_referrals.update"
  // Audit & security
  | "audit_logs.view"
  | "audit_logs.export"
  | "security_settings.view"
  | "security_settings.update"
  | "integration_settings.view"
  | "integration_settings.update"
  // Service Review Center (third-party vendor & integration governance)
  | "service_reviews.view"
  | "service_reviews.create"
  | "service_reviews.review"
  | "service_reviews.approve"
  | "service_reviews.owner_decide"
  | "service_reviews.export"
  // User management
  | "users.view"
  | "users.create"
  | "users.update"
  | "users.delete"
  | "users.role_assign"
  // ─── Higher Study platform ──────────────────────────────────────────
  | "higher-study.dashboard.view"
  | "higher-study.universities.view"
  | "higher-study.universities.create"
  | "higher-study.universities.update"
  | "higher-study.universities.delete"
  | "higher-study.universities.verify"
  | "higher-study.universities.publish"
  | "higher-study.courses.view"
  | "higher-study.courses.create"
  | "higher-study.courses.update"
  | "higher-study.courses.delete"
  | "higher-study.courses.verify"
  | "higher-study.courses.publish"
  | "higher-study.scholarships.view"
  | "higher-study.scholarships.create"
  | "higher-study.scholarships.update"
  | "higher-study.scholarships.delete"
  | "higher-study.scholarships.verify"
  | "higher-study.scholarships.publish"
  | "higher-study.research.view"
  | "higher-study.research.create"
  | "higher-study.research.update"
  | "higher-study.research.delete"
  | "higher-study.research.verify"
  | "higher-study.research.publish"
  | "higher-study.supervisors.view"
  | "higher-study.supervisors.create"
  | "higher-study.supervisors.update"
  | "higher-study.supervisors.delete"
  | "higher-study.supervisors.verify"
  | "higher-study.supervisors.publish"
  | "higher-study.resources.view"
  | "higher-study.resources.create"
  | "higher-study.resources.update"
  | "higher-study.resources.delete"
  | "higher-study.resources.verify"
  | "higher-study.resources.publish"
  | "higher-study.countries.view"
  | "higher-study.countries.create"
  | "higher-study.countries.update"
  | "higher-study.countries.delete"
  | "higher-study.cities.view"
  | "higher-study.cities.create"
  | "higher-study.cities.update"
  | "higher-study.cities.delete"
  | "higher-study.subjects.view"
  | "higher-study.subjects.create"
  | "higher-study.subjects.update"
  | "higher-study.subjects.delete"
  | "higher-study.intakes.view"
  | "higher-study.intakes.create"
  | "higher-study.intakes.update"
  | "higher-study.intakes.delete"
  | "higher-study.events.view"
  | "higher-study.events.create"
  | "higher-study.events.update"
  | "higher-study.events.delete"
  | "higher-study.student-stories.view"
  | "higher-study.student-stories.create"
  | "higher-study.student-stories.update"
  | "higher-study.student-stories.delete"
  | "higher-study.research-areas.view"
  | "higher-study.research-areas.create"
  | "higher-study.research-areas.update"
  | "higher-study.research-areas.delete"
  | "higher-study.import"
  | "higher-study.audit.view"
  | "higher-study.referrals.view"
  // ─── English Learning platform ──────────────────────────────────────
  | "english-learning.dashboard.view"
  | "english-learning.courses.view"
  | "english-learning.courses.create"
  | "english-learning.courses.update"
  | "english-learning.courses.delete"
  | "english-learning.courses.publish"
  | "english-learning.lessons.view"
  | "english-learning.lessons.create"
  | "english-learning.lessons.update"
  | "english-learning.lessons.delete"
  | "english-learning.practice-tests.view"
  | "english-learning.practice-tests.create"
  | "english-learning.practice-tests.update"
  | "english-learning.practice-tests.delete"
  | "english-learning.questions.view"
  | "english-learning.questions.create"
  | "english-learning.questions.update"
  | "english-learning.questions.delete"
  | "english-learning.tutors.view"
  | "english-learning.tutors.create"
  | "english-learning.tutors.update"
  | "english-learning.tutors.delete"
  | "english-learning.resources.view"
  | "english-learning.resources.create"
  | "english-learning.resources.update"
  | "english-learning.resources.delete"
  | "english-learning.audit.view"
  | "english-learning.referrals.view"
  // ─── WhatsApp AI Agent ────────────────────────────────────────────
  | "whatsapp.view"
  | "whatsapp.send"
  | "whatsapp.manage"
  // ─── SMS (free provider failover loop)
  | "sms.send"
  // ─── Social Command Center ────────────────────────────────────────
  | "social.view"
  | "social.accounts.manage"
  | "social.inbox.reply"
  | "social.approvals.decide"
  | "social.automation.manage"
  | "social.personality.manage"
  | "social.content.manage"
  | "social.content.publish"
  // First-party Community and independent Website Comment Center
  | "community.moderate"
  | "community.settings.manage"
  | "website_comments.view"
  | "website_comments.moderate"
  | "website_comments.settings.manage"
  // Owner-editable family page (OWNER and SUPER_ADMIN only)
  | "family.view"
  | "family.update"
  // Brahma AI Evo listing — an external project. `brahma.admin` is the
  // privileged set (licence position, integration status, permission records);
  // `brahma.content` is public copy and approved media; `brahma.enquiry` is the
  // enquiry inbox. No public role holds any of them.
  | "brahma.view"
  | "brahma.content"
  | "brahma.enquiry.view"
  | "brahma.enquiry.update"
  | "brahma.enquiry.export"
  | "brahma.admin"
  | "brahma.audit"
  // White-label platform layer. `platform.view` reads the service record;
  // `platform.manage` changes identity and enablement; `platform.approve` is
  // the SUPER_ADMIN-only gate for integration and licence changes;
  // `platform.capabilities` promotes a capability to VERIFIED_ACTIVE;
  // `platform.incidents` opens and resolves incidents.
  | "platform.view"
  | "platform.manage"
  | "platform.approve"
  | "platform.capabilities"
  | "platform.incidents"
  // ALAMINN Intelligence Grid. `intelligence_grid.view` reads the command
  // centre; `intelligence_grid.operate` runs tasks and manages providers;
  // `intelligence_grid.approve` releases approval-gated tasks and publishes
  // skills; `intelligence_grid.security` reads secrets-adjacent configuration
  // and the audit centre.
  | "intelligence_grid.view"
  | "intelligence_grid.operate"
  | "intelligence_grid.approve"
  | "intelligence_grid.security";

const MATRIX: Partial<Record<UserRole, Permission[]>> = {
  COMMUNITY_MEMBER: [],
  EXECUTIVE_ASSISTANT: [
    "dashboard.view",
    "contacts.view",
    "contacts.update",
    "inquiries.view",
    "inquiries.update",
    "opportunities.view",
    "opportunities.update",
    "meetings.view",
    "meetings.update",
    "ai_tasks.view",
    "ai_tasks.create",
    "ai_tasks.update",
    "articles.view",
    "endorsements.view",
    "newsletter.view",
    "sms.send",
    "service_reviews.view",
    "service_reviews.create",
  ],
  CRM_MANAGER: [
    "dashboard.view",
    "contacts.view",
    "contacts.create",
    "contacts.update",
    "contacts.export",
    "inquiries.view",
    "inquiries.create",
    "inquiries.update",
    "inquiries.export",
    "opportunities.view",
    "opportunities.create",
    "opportunities.update",
    "opportunities.export",
    "meetings.view",
    "meetings.update",
    "newsletter.view",
    "newsletter.export",
    "whatsapp.view",
    "whatsapp.send",
    "sms.send",
    "social.view",
    "social.inbox.reply",
    "service_reviews.view",
    "service_reviews.create",
  ],
  PARTNERSHIP_MANAGER: [
    "dashboard.view",
    "contacts.view",
    "contacts.update",
    "inquiries.view",
    "inquiries.update",
    "opportunities.view",
    "opportunities.update",
    "partnerships.view",
    "partnerships.update",
    "student_referrals.view",
    "student_referrals.update",
    "meetings.view",
    "meetings.update",
    "service_reviews.view",
    "service_reviews.create",
  ],
  CONTENT_MANAGER: [
    "dashboard.view",
    // Brahma listing: public descriptions and approved media only. A content
    // manager cannot read enquiries, change the licence position or touch the
    // integration status.
    "brahma.view",
    "brahma.content",
    "platform.view",
    "articles.view",
    "articles.create",
    "articles.update",
    "articles.publish",
    "resources.view",
    "resources.create",
    "resources.update",
    "resources.delete",
    "impact_records.view",
    "impact_records.create",
    "impact_records.update",
    "case_studies.view",
    "case_studies.update",
    "endorsements.view",
    "endorsements.update",
    "newsletter.view",
    "newsletter.send",
    "email.send",
    "ai_tasks.view",
    "ai_tasks.create",
    "ai_tasks.update",
    "website_comments.view",
    "website_comments.moderate",
    "community.moderate",
    "service_reviews.view",
    "service_reviews.create",
  ],
  MARKETING_MANAGER: [
    "dashboard.view",
    "social.view",
    "social.inbox.reply",
    "social.content.manage",
    "social.content.publish",
    "articles.view",
    "articles.update",
    "articles.publish",
    "resources.view",
    "resources.update",
    "projects.view",
    "projects.update",
    "case_studies.view",
    "case_studies.update",
    "endorsements.view",
    "impact_records.view",
    "impact_records.update",
    "newsletter.view",
    "newsletter.export",
    "newsletter.send",
    "sms.send",
    "email.send",
    "ai_tasks.view",
    "ai_tasks.create",
    "ai_tasks.update",
    "social.automation.manage",
    "service_reviews.view",
    "service_reviews.create",
  ],
  PROJECT_MANAGER: [
    "dashboard.view",
    // Grid: views and approves, never operates. Approval without execution is the
    // point: the person who releases work to execution is not the person who
    // starts it, so a task run by an AI_REVIEWER must be released by someone else.
    // A manager who could also operate would be able to approve their own work,
    // which is a gate that does not gate anything.
    "intelligence_grid.view",
    "intelligence_grid.approve",
    // Brahma listing: the project administrator role the brief describes —
    // approved copy, media and the enquiry inbox. Deliberately excludes
    // `brahma.admin` (licence and integration status) and `brahma.audit`.
    "brahma.view",
    "brahma.content",
    "brahma.enquiry.view",
    "brahma.enquiry.update",
    "brahma.enquiry.export",
    // Platform: may run the service day to day, may not approve integration or
    // licence changes, and may not promote a capability to VERIFIED_ACTIVE.
    "platform.view",
    "platform.manage",
    "platform.incidents",
    "projects.view",
    "projects.create",
    "projects.update",
    "case_studies.view",
    "case_studies.create",
    "case_studies.update",
    "impact_records.view",
    "impact_records.update",
    "contacts.view",
    "inquiries.view",
    "opportunities.view",
    "meetings.view",
    "meetings.update",
    "service_reviews.view",
    "service_reviews.create",
  ],
  AI_REVIEWER: [
    "dashboard.view",
    "ai_tasks.view",
    "ai_tasks.update",
    "ai_approvals.view",
    "ai_approvals.decide",
    "articles.view",
    "audit_logs.view",
    "whatsapp.view",
    "whatsapp.send",
    "whatsapp.manage",
    "sms.send",
    "social.view",
    "social.inbox.reply",
    "social.approvals.decide",
    "service_reviews.view",
    "service_reviews.review",
    // Grid: an AI reviewer may inspect and run work, but releasing an
    // approval-gated task or publishing a skill needs `approve`, which they
    // do not hold.
    "intelligence_grid.view",
    "intelligence_grid.operate",
  ],
  SECURITY_AUDITOR: [
    "dashboard.view",
    "audit_logs.view",
    "audit_logs.export",
    "security_settings.view",
    "integration_settings.view",
    "users.view",
    "service_reviews.view",
    "service_reviews.review",
    "service_reviews.export",
    // Grid: read-only plus the security surface. Deliberately no `operate` —
    // an auditor who can start tasks is not an auditor — and no `approve`.
    "intelligence_grid.view",
    "intelligence_grid.security",
  ],
  VIEWER: ["dashboard.view"],
};

/**
 * Compile-time exhaustiveness map: TypeScript fails the build if any literal
 * added to `Permission` is omitted here. `ALL_PERMISSIONS` is derived directly
 * from `Object.keys(PERMISSION_REGISTRY)` so `SUPER_ADMIN` and `OWNER` can
 * never silently lose a permission again.
 */
const PERMISSION_REGISTRY = {
  "dashboard.view": true,
  "contacts.view": true,
  "contacts.create": true,
  "contacts.update": true,
  "contacts.delete": true,
  "contacts.export": true,
  "inquiries.view": true,
  "inquiries.create": true,
  "inquiries.update": true,
  "inquiries.delete": true,
  "inquiries.export": true,
  "opportunities.view": true,
  "opportunities.create": true,
  "opportunities.update": true,
  "opportunities.delete": true,
  "opportunities.export": true,
  "meetings.view": true,
  "meetings.update": true,
  "meetings.delete": true,
  "ai_tasks.view": true,
  "ai_tasks.create": true,
  "ai_tasks.update": true,
  "ai_tasks.delete": true,
  "ai_approvals.view": true,
  "ai_approvals.decide": true,
  "articles.view": true,
  "articles.create": true,
  "articles.update": true,
  "articles.publish": true,
  "articles.delete": true,
  "resources.view": true,
  "resources.create": true,
  "resources.update": true,
  "resources.delete": true,
  "projects.view": true,
  "projects.create": true,
  "projects.update": true,
  "projects.delete": true,
  "case_studies.view": true,
  "case_studies.create": true,
  "case_studies.update": true,
  "case_studies.delete": true,
  "endorsements.view": true,
  "endorsements.update": true,
  "impact_records.view": true,
  "impact_records.create": true,
  "impact_records.update": true,
  "impact_records.delete": true,
  "newsletter.view": true,
  "newsletter.export": true,
  "newsletter.send": true,
  "email.send": true,
  "partnerships.view": true,
  "partnerships.update": true,
  "student_referrals.view": true,
  "student_referrals.update": true,
  "audit_logs.view": true,
  "audit_logs.export": true,
  "security_settings.view": true,
  "security_settings.update": true,
  "integration_settings.view": true,
  "integration_settings.update": true,
  "service_reviews.view": true,
  "service_reviews.create": true,
  "service_reviews.review": true,
  "service_reviews.approve": true,
  "service_reviews.owner_decide": true,
  "service_reviews.export": true,
  "users.view": true,
  "users.create": true,
  "users.update": true,
  "users.delete": true,
  "users.role_assign": true,
  "higher-study.dashboard.view": true,
  "higher-study.universities.view": true,
  "higher-study.universities.create": true,
  "higher-study.universities.update": true,
  "higher-study.universities.delete": true,
  "higher-study.universities.verify": true,
  "higher-study.universities.publish": true,
  "higher-study.courses.view": true,
  "higher-study.courses.create": true,
  "higher-study.courses.update": true,
  "higher-study.courses.delete": true,
  "higher-study.courses.verify": true,
  "higher-study.courses.publish": true,
  "higher-study.scholarships.view": true,
  "higher-study.scholarships.create": true,
  "higher-study.scholarships.update": true,
  "higher-study.scholarships.delete": true,
  "higher-study.scholarships.verify": true,
  "higher-study.scholarships.publish": true,
  "higher-study.research.view": true,
  "higher-study.research.create": true,
  "higher-study.research.update": true,
  "higher-study.research.delete": true,
  "higher-study.research.verify": true,
  "higher-study.research.publish": true,
  "higher-study.supervisors.view": true,
  "higher-study.supervisors.create": true,
  "higher-study.supervisors.update": true,
  "higher-study.supervisors.delete": true,
  "higher-study.supervisors.verify": true,
  "higher-study.supervisors.publish": true,
  "higher-study.resources.view": true,
  "higher-study.resources.create": true,
  "higher-study.resources.update": true,
  "higher-study.resources.delete": true,
  "higher-study.resources.verify": true,
  "higher-study.resources.publish": true,
  "higher-study.countries.view": true,
  "higher-study.countries.create": true,
  "higher-study.countries.update": true,
  "higher-study.countries.delete": true,
  "higher-study.cities.view": true,
  "higher-study.cities.create": true,
  "higher-study.cities.update": true,
  "higher-study.cities.delete": true,
  "higher-study.subjects.view": true,
  "higher-study.subjects.create": true,
  "higher-study.subjects.update": true,
  "higher-study.subjects.delete": true,
  "higher-study.intakes.view": true,
  "higher-study.intakes.create": true,
  "higher-study.intakes.update": true,
  "higher-study.intakes.delete": true,
  "higher-study.events.view": true,
  "higher-study.events.create": true,
  "higher-study.events.update": true,
  "higher-study.events.delete": true,
  "higher-study.student-stories.view": true,
  "higher-study.student-stories.create": true,
  "higher-study.student-stories.update": true,
  "higher-study.student-stories.delete": true,
  "higher-study.research-areas.view": true,
  "higher-study.research-areas.create": true,
  "higher-study.research-areas.update": true,
  "higher-study.research-areas.delete": true,
  "higher-study.import": true,
  "higher-study.audit.view": true,
  "higher-study.referrals.view": true,
  "english-learning.dashboard.view": true,
  "english-learning.courses.view": true,
  "english-learning.courses.create": true,
  "english-learning.courses.update": true,
  "english-learning.courses.delete": true,
  "english-learning.courses.publish": true,
  "english-learning.lessons.view": true,
  "english-learning.lessons.create": true,
  "english-learning.lessons.update": true,
  "english-learning.lessons.delete": true,
  "english-learning.practice-tests.view": true,
  "english-learning.practice-tests.create": true,
  "english-learning.practice-tests.update": true,
  "english-learning.practice-tests.delete": true,
  "english-learning.questions.view": true,
  "english-learning.questions.create": true,
  "english-learning.questions.update": true,
  "english-learning.questions.delete": true,
  "english-learning.tutors.view": true,
  "english-learning.tutors.create": true,
  "english-learning.tutors.update": true,
  "english-learning.tutors.delete": true,
  "english-learning.resources.view": true,
  "english-learning.resources.create": true,
  "english-learning.resources.update": true,
  "english-learning.resources.delete": true,
  "english-learning.audit.view": true,
  "english-learning.referrals.view": true,
  "whatsapp.view": true,
  "whatsapp.send": true,
  "whatsapp.manage": true,
  "sms.send": true,
  "social.view": true,
  "social.accounts.manage": true,
  "social.inbox.reply": true,
  "social.approvals.decide": true,
  "social.automation.manage": true,
  "social.personality.manage": true,
  "social.content.manage": true,
  "social.content.publish": true,
  "community.moderate": true,
  "community.settings.manage": true,
  "website_comments.view": true,
  "website_comments.moderate": true,
  "website_comments.settings.manage": true,
  "family.view": true,
  "family.update": true,
  "brahma.view": true,
  "brahma.content": true,
  "brahma.enquiry.view": true,
  "brahma.enquiry.update": true,
  "brahma.enquiry.export": true,
  "brahma.admin": true,
  "brahma.audit": true,
  "platform.view": true,
  "platform.manage": true,
  "platform.approve": true,
  "platform.capabilities": true,
  "platform.incidents": true,
  "intelligence_grid.view": true,
  "intelligence_grid.operate": true,
  "intelligence_grid.approve": true,
  "intelligence_grid.security": true,
} as const satisfies Record<Permission, true>;

export const ALL_PERMISSIONS: Permission[] = Object.keys(PERMISSION_REGISTRY) as Permission[];

/**
 * Returns the full set of permissions granted to a role.
 * SUPER_ADMIN and OWNER receive every permission.
 */
export function rolePermissions(role: UserRole): Set<Permission> {
  if (role === "SUPER_ADMIN" || role === "OWNER") {
    return new Set(ALL_PERMISSIONS);
  }
  return new Set(MATRIX[role] ?? []);
}

/** True if `role` grants `perm`. */
/**
 * True for owner-level privileged roles (`SUPER_ADMIN` and `OWNER`).
 * Both roles hold `ALL_PERMISSIONS` and are subject to privileged MFA,
 * governance, and private-owner trust-boundary controls.
 */
export function isPrivilegedRole(
  role: string | null | undefined,
): role is "SUPER_ADMIN" | "OWNER" {
  return role === "SUPER_ADMIN" || role === "OWNER";
}

export function hasPermission(role: UserRole | null | undefined, perm: Permission): boolean {
  if (!role) return false;
  return rolePermissions(role).has(perm);
}

/** Human-readable label for the admin UI. */
export const ROLE_LABELS: Record<UserRole, string> = {
  SUPER_ADMIN: "Super Admin",
  OWNER: "Owner",
  COMMUNITY_MEMBER: "Community Member",
  EXECUTIVE_ASSISTANT: "Executive Assistant",
  CRM_MANAGER: "CRM Manager",
  PARTNERSHIP_MANAGER: "Partnership Manager",
  CONTENT_MANAGER: "Content Manager",
  MARKETING_MANAGER: "Marketing Manager",
  PROJECT_MANAGER: "Project Manager",
  AI_REVIEWER: "AI Reviewer",
  SECURITY_AUDITOR: "Security Auditor",
  VIEWER: "Viewer",
};

/** Roles that may appear in the login form picklist (excludes OWNER which is provisioned). */
export const SELECTABLE_ROLES: UserRole[] = ALL_ROLES.filter((r) => r !== "OWNER");

/** Normalize an unknown string into a UserRole, or null if invalid. */
export function normalizeRole(value: unknown): UserRole | null {
  if (typeof value !== "string") return null;
  return ALL_ROLES.includes(value as UserRole) ? (value as UserRole) : null;
}

// ─── Role hierarchy (Rule 1f) ──────────────────────────────────────────────
export const ROLE_RANK: Record<UserRole, number> = {
  SUPER_ADMIN: 100,
  OWNER: 90,
  COMMUNITY_MEMBER: 0,
  EXECUTIVE_ASSISTANT: 80,
  CRM_MANAGER: 70,
  PARTNERSHIP_MANAGER: 70,
  CONTENT_MANAGER: 70,
  MARKETING_MANAGER: 70,
  PROJECT_MANAGER: 70,
  SECURITY_AUDITOR: 60,
  AI_REVIEWER: 50,
  VIEWER: 10,
};

/** True when `role` sits at or above `minimum` in the hierarchy. */
export function hasMinimumRole(
  role: UserRole | string | null | undefined,
  minimum: UserRole,
): boolean {
  const normalized = normalizeRole(role);
  if (!normalized) return false;
  return ROLE_RANK[normalized] >= ROLE_RANK[minimum];
}

export type RoleCheck =
  | { ok: true; role: UserRole }
  | { ok: false; error: Response };

export function requireRole(
  role: UserRole | string | null | undefined,
  minimum: UserRole,
): RoleCheck {
  const normalized = normalizeRole(role);
  if (!normalized) {
    return {
      ok: false,
      error: NextResponse.json(
        {
          success: false,
          error: "unauthorized",
          message: "Authentication required.",
          data: null,
          meta: {},
          errors: ["unauthenticated"],
        },
        { status: 401 },
      ),
    };
  }
  if (ROLE_RANK[normalized] < ROLE_RANK[minimum]) {
    return {
      ok: false,
      error: NextResponse.json(
        {
          success: false,
          error: "forbidden",
          message: `Requires ${minimum} or higher.`,
          data: null,
          meta: {},
          errors: ["insufficient_role"],
        },
        { status: 403 },
      ),
    };
  }
  return { ok: true, role: normalized };
}
