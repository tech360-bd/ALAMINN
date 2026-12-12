/**
 * Command Center workspace registry.
 *
 * The fifteen workspaces A–O are the primary navigation of the Executive
 * Command Center. Every href is an existing admin route; the coverage test
 * in tests/unit/workspace-registry.test.ts fails when a route is added
 * without a home or a link points at a page that does not exist.
 *
 * "Platforms" holds the products that the Command Center operates but that
 * are not one of the fifteen workspaces (Higher Study, English Learning,
 * Community). They stay reachable from the same navigation.
 */
import type { LucideIcon } from "lucide-react";
import {
  Activity,
  BarChart3,
  BookOpen,
  Bot,
  FileText,
  FolderKanban,
  GraduationCap,
  Inbox,
  Layers,
  LayoutDashboard,
  Mail,
  Megaphone,
  MessageCircle,
  MessagesSquare,
  Plug,
  Share2,
  ShieldCheck,
  Users,
  Workflow,
} from "lucide-react";

export type WorkspaceId =
  | "overview"
  | "twin"
  | "inbox"
  | "social"
  | "email"
  | "messaging"
  | "crm"
  | "content"
  | "campaigns"
  | "automation"
  | "projects"
  | "analytics"
  | "integrations"
  | "governance"
  | "system";

export interface WorkspaceLink {
  href: string;
  label: string;
}

export interface Workspace {
  id: WorkspaceId;
  /** Position in the A–O sequence. */
  letter: string;
  label: string;
  /** Short purpose line shown in the switcher and the command palette. */
  summary: string;
  /** The workspace hub. */
  href: string;
  icon: LucideIcon;
  links: WorkspaceLink[];
}

export const WORKSPACES: Workspace[] = [
  {
    id: "overview",
    letter: "A",
    label: "Executive Overview",
    summary: "Live counters for every workspace and what needs a decision.",
    href: "/admin",
    icon: LayoutDashboard,
    links: [{ href: "/admin/notifications", label: "Notifications" }],
  },
  {
    id: "twin",
    letter: "B",
    label: "AI Digital Twin",
    summary: "One agent identity: tasks, conversations, memory and approvals.",
    href: "/admin/ai-agents",
    icon: Bot,
    links: [
      { href: "/admin/alamin-ai", label: "Alamin AI Workstation" },
      { href: "/admin/ai-assistant", label: "AI Assistant" },
      { href: "/admin/ai-chat", label: "AI Chat" },
      { href: "/admin/ai-providers", label: "AI Providers" },
      { href: "/admin/ai-assistant/humanizer", label: "Content Humanizer" },
    ],
  },
  {
    id: "inbox",
    letter: "C",
    label: "Unified Inbox",
    summary: "Every channel in one conversation list.",
    href: "/admin/inbox",
    icon: Inbox,
    links: [
      { href: "/admin/social/inbox", label: "Social Inbox" },
      { href: "/admin/social/comments", label: "Social Comments" },
      { href: "/admin/live-chat", label: "Live Support Desk" },
      { href: "/admin/website-comments", label: "Website Comments" },
    ],
  },
  {
    id: "social",
    letter: "D",
    label: "Social Command Center",
    summary: "Connected accounts, content calendar, publishing and rules.",
    href: "/admin/social",
    icon: Share2,
    links: [
      { href: "/admin/social/accounts", label: "Connected Accounts" },
      { href: "/admin/social/content", label: "Content & Calendar" },
      { href: "/admin/social-scheduler", label: "Social Scheduler" },
      { href: "/admin/social/approvals", label: "Approval Queue" },
      { href: "/admin/social/rules", label: "Automation Rules" },
      { href: "/admin/social/personality", label: "AI Personality" },
      { href: "/admin/communication-controls", label: "AI Communication Controls" },
    ],
  },
  {
    id: "email",
    letter: "E",
    label: "Email Center",
    summary: "Providers, templates, campaigns and the delivery queue.",
    href: "/admin/email",
    icon: Mail,
    links: [
      { href: "/admin/email-builder", label: "Email Builder" },
      { href: "/admin/newsletter", label: "Newsletter" },
    ],
  },
  {
    id: "messaging",
    letter: "F",
    label: "WhatsApp & SMS",
    summary: "Business messaging: numbers, templates, consent and delivery.",
    href: "/admin/whatsapp-ai",
    icon: MessageCircle,
    links: [{ href: "/admin/sms", label: "SMS Gateway" }],
  },
  {
    id: "crm",
    letter: "G",
    label: "CRM & Contacts",
    summary: "Contacts, companies, inquiries, pipeline and meetings.",
    href: "/admin/crm",
    icon: Users,
    links: [
      { href: "/admin/contacts", label: "Contacts" },
      { href: "/admin/contacts/fields", label: "Custom Fields" },
      { href: "/admin/companies", label: "Companies" },
      { href: "/admin/inquiries", label: "Inquiries" },
      { href: "/admin/opportunities", label: "Opportunities" },
      { href: "/admin/meetings", label: "Meetings" },
      { href: "/admin/notes", label: "Notes" },
    ],
  },
  {
    id: "content",
    letter: "H",
    label: "Content Studio",
    summary: "Website CMS, articles, case studies, media and documents.",
    href: "/admin/cms",
    icon: FileText,
    links: [
      { href: "/admin/journal", label: "Journal Studio" },
      { href: "/admin/articles", label: "Articles" },
      { href: "/admin/case-studies", label: "Case Studies" },
      { href: "/admin/endorsements", label: "Endorsements" },
      { href: "/admin/media", label: "Media" },
      { href: "/admin/images", label: "Image Library" },
      { href: "/admin/documents", label: "Documents" },
      { href: "/admin/video-studio", label: "Video Studio / AI Storyboards" },
      { href: "/admin/video-studio#youtube-channels", label: "YouTube Channels & Uploads" },
      { href: "/admin/video-studio#video-library", label: "YouTube Video Library" },
    ],
  },
  {
    id: "campaigns",
    letter: "I",
    label: "Campaigns & Marketing",
    summary: "Campaigns and the search-visibility engines behind them.",
    href: "/admin/marketing",
    icon: Megaphone,
    links: [
      { href: "/admin/seo-dashboard", label: "SEO Engine Audit" },
      { href: "/admin/seo", label: "SEO" },
      { href: "/admin/aeo", label: "AEO Engine" },
    ],
  },
  {
    id: "automation",
    letter: "J",
    label: "Automation Studio",
    summary: "Rules, sequences, run history and workflow diagrams.",
    href: "/admin/automation",
    icon: Workflow,
    links: [{ href: "/admin/diagrams", label: "Diagram Designer" }],
  },
  {
    id: "projects",
    letter: "K",
    label: "Projects & Tasks",
    summary: "Delivery: projects, tasks and deadlines.",
    href: "/admin/projects",
    icon: FolderKanban,
    links: [
      { href: "/admin/tasks", label: "Tasks" },
    ],
  },
  {
    id: "analytics",
    letter: "L",
    label: "Analytics & Reports",
    summary: "Site events and system analytics.",
    href: "/admin/analytics",
    icon: BarChart3,
    links: [{ href: "/admin/analytics-dashboard", label: "System Analytics" }],
  },
  {
    id: "integrations",
    letter: "M",
    label: "Integrations Hub",
    summary: "Provider registry, connection state and health.",
    href: "/admin/integrations",
    icon: Plug,
    links: [{ href: "/admin/api-platform", label: "API Platform" }],
  },
  {
    id: "governance",
    letter: "N",
    label: "Approvals & Governance",
    summary: "Approval queues, roles, users and service reviews.",
    href: "/admin/approvals",
    icon: ShieldCheck,
    links: [
      { href: "/admin/roles", label: "Roles & Permissions" },
      { href: "/admin/users", label: "Users" },
      { href: "/admin/service-reviews", label: "Service Reviews" },
    ],
  },
  {
    id: "system",
    letter: "O",
    label: "System Health & Audit",
    summary: "Health records, audit trail and settings.",
    href: "/admin/audit-logs",
    icon: Activity,
    links: [{ href: "/admin/settings", label: "Settings" }],
  },
];

export interface NavSection {
  label: string;
  icon: LucideIcon;
  links: WorkspaceLink[];
}

/** Products operated by the Command Center that are not one of the fifteen workspaces. */
export const PLATFORM_SECTIONS: NavSection[] = [
  /**
   * Platform Management.
   *
   * Listed first because it is not a content product: it is the institutional
   * record for services the site offers — upstream provider, licence, and the
   * evidence behind every claimed capability. Public surfaces carry the Alaminn
   * name only; the truth behind the name lives here.
   */
  {
    label: "Platform Management",
    icon: Layers,
    links: [
      { href: "/admin/intelligence-grid", label: "Intelligence Grid" },
      { href: "/admin/platform/ai-services", label: "AI Services" },
      { href: "/admin/projects/brahma-ai-evo", label: "Desktop Intelligence listing" },
    ],
  },
  {
    label: "Higher Study",
    icon: GraduationCap,
    links: [
      { href: "/admin/higher-study", label: "Higher Ed Overview" },
      { href: "/admin/higher-study/monitoring", label: "Data Monitoring" },
      { href: "/admin/higher-study/intelligence", label: "Intelligence" },
      { href: "/admin/higher-study/countries", label: "Countries" },
      { href: "/admin/higher-study/cities", label: "Cities" },
      { href: "/admin/higher-study/universities", label: "Universities" },
      { href: "/admin/higher-study/courses", label: "Courses" },
      { href: "/admin/higher-study/scholarships", label: "Scholarships" },
      { href: "/admin/higher-study/subjects", label: "Subjects" },
      { href: "/admin/higher-study/intakes", label: "Intakes" },
      { href: "/admin/higher-study/supervisors", label: "Supervisors" },
      { href: "/admin/higher-study/research-areas", label: "Research Areas" },
      { href: "/admin/higher-study/research-projects", label: "Research Projects" },
      { href: "/admin/higher-study/resources", label: "Resources" },
      { href: "/admin/higher-study/student-stories", label: "Student Stories" },
      { href: "/admin/higher-study/events", label: "Events" },
    ],
  },
  {
    label: "English Learning",
    icon: BookOpen,
    links: [
      { href: "/admin/english-learning/courses", label: "Courses" },
      { href: "/admin/english-learning/lessons", label: "Lessons" },
      { href: "/admin/english-learning/practice-tests", label: "Practice Tests" },
      { href: "/admin/english-learning/questions", label: "Questions" },
      { href: "/admin/english-learning/tutors", label: "Tutors" },
      { href: "/admin/english-learning/resources", label: "Resources" },
    ],
  },
  {
    label: "Community",
    icon: MessagesSquare,
    links: [{ href: "/admin/community", label: "Community Moderation" }],
  },
  {
    // The owner's own page. The route itself is restricted to the
    // family.view permission (OWNER and SUPER_ADMIN).
    label: "Family",
    icon: Users,
    links: [{ href: "/admin/family", label: "Family Page" }],
  },
];

/** Actions offered in the command palette and the top-bar quick menu. Each one opens a real page. */
export const QUICK_ACTIONS: WorkspaceLink[] = [
  { href: "/admin/alamin-ai", label: "Launch Alamin AI" },
  { href: "/admin/ai-assistant", label: "New AI task" },
  { href: "/admin/social/content", label: "Compose social post" },
  { href: "/admin/articles", label: "Write article" },
  { href: "/admin/marketing", label: "New campaign" },
  { href: "/admin/contacts", label: "Add contact" },
  { href: "/admin/inbox", label: "Open unified inbox" },
];

export const WORKSPACE_BY_ID: Record<WorkspaceId, Workspace> = Object.fromEntries(
  WORKSPACES.map((w) => [w.id, w])
) as Record<WorkspaceId, Workspace>;

export const ALL_NAV_LINKS: WorkspaceLink[] = [
  ...WORKSPACES.flatMap((w) => [{ href: w.href, label: w.label }, ...w.links]),
  ...PLATFORM_SECTIONS.flatMap((s) => s.links),
];

/**
 * Longest href that is a prefix of `pathname` wins, so `/admin/social/inbox`
 * resolves to the Social Inbox link rather than to the `/admin/social` hub.
 * `/admin` itself is an exact match and is treated as a prefix of nothing else.
 */
export function findActiveLink(pathname: string): WorkspaceLink | null {
  let best: WorkspaceLink | null = null;
  for (const link of ALL_NAV_LINKS) {
    if (link.href === "/admin") {
      if (pathname === "/admin") return link;
      continue;
    }
    if (pathname === link.href || pathname.startsWith(`${link.href}/`)) {
      if (!best || link.href.length > best.href.length) best = link;
    }
  }
  return best;
}

/** The workspace a pathname belongs to, or null for platform pages. */
export function findWorkspace(pathname: string): Workspace | null {
  const active = findActiveLink(pathname);
  if (!active) return null;
  for (const w of WORKSPACES) {
    if (w.href === active.href || w.links.some((l) => l.href === active.href)) return w;
  }
  return null;
}

export function findPlatformSection(pathname: string): NavSection | null {
  const active = findActiveLink(pathname);
  if (!active) return null;
  return PLATFORM_SECTIONS.find((s) => s.links.some((l) => l.href === active.href)) ?? null;
}

