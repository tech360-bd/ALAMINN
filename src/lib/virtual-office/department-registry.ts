/**
 * Department Workspaces Registry & State Engine (Section 4)
 * =========================================================
 * Provides unified, governed workspaces across all 9 core departments:
 *   A. Executive Office
 *   B. Engineering Department
 *   C. AI Research & Development
 *   D. Marketing Department
 *   E. Communication Center
 *   F. Education Department
 *   G. Media Production Studio
 *   H. Infrastructure & Operations
 *   I. Security & Governance
 */

export type DepartmentId =
  | "executive"
  | "engineering"
  | "ai_rd"
  | "marketing"
  | "communication"
  | "education"
  | "media"
  | "infrastructure"
  | "security";

export interface DepartmentSummary {
  id: DepartmentId;
  code: string;
  name: string;
  nameBn: string;
  headSpecialist: string;
  summary: string;
  activeTasks: number;
  pendingApprovals: number;
  health: "optimal" | "active" | "warning" | "idle";
  kpis: { label: string; value: string | number }[];
  quickActions: { id: string; label: string; labelBn: string; risk: "L0" | "L1" | "L2" | "L3" | "L4" }[];
}

export const DEPARTMENTS: DepartmentSummary[] = [
  {
    id: "executive",
    code: "EXEC",
    name: "Executive Office",
    nameBn: "এক্সিকিউটিভ অফিস",
    headSpecialist: "Bahar AI Executive Coordinator",
    summary: "Owner command center, company-wide strategic briefings, approvals & task delegation.",
    activeTasks: 3,
    pendingApprovals: 1,
    health: "optimal",
    kpis: [
      { label: "Active Operations", value: 9 },
      { label: "Pending Approvals", value: 1 },
      { label: "Daily Briefing", value: "Ready" },
    ],
    quickActions: [
      { id: "daily_briefing", label: "Generate Daily Briefing", labelBn: "দৈনিক ব্রিফিং তৈরি করো", risk: "L0" },
      { id: "audit_all_repos", label: "Audit All Repositories", labelBn: "সকল গিটহাব রিপোজিটরি অডিট করো", risk: "L0" },
      { id: "review_approvals", label: "Review Pending Approvals", labelBn: "পেন্ডিং অনুমোদন পর্যালোচনা করো", risk: "L2" },
    ],
  },
  {
    id: "engineering",
    code: "ENG",
    name: "Engineering Department",
    nameBn: "ইঞ্জিনিয়ারিং বিভাগ",
    headSpecialist: "coding_agent & software_architect_agent",
    summary: "GitHub repositories, branches, pull requests, test execution, CI checks & release management.",
    activeTasks: 4,
    pendingApprovals: 0,
    health: "optimal",
    kpis: [
      { label: "Tracked Repos", value: 4 },
      { label: "Active PRs", value: 0 },
      { label: "CI Check Status", value: "Passing" },
    ],
    quickActions: [
      { id: "inspect_changes", label: "Inspect Git Changes", labelBn: "গিট পরিবর্তন পরীক্ষা করো", risk: "L0" },
      { id: "run_test_suite", label: "Run Automated Test Suite", labelBn: "স্বয়ংক্রিয় টেস্ট চালাও", risk: "L1" },
      { id: "create_safe_branch", label: "Create Isolated Fix Branch", labelBn: "আইসোলেটেড ফিক্স ব্রাঞ্চ তৈরি করো", risk: "L1" },
    ],
  },
  {
    id: "ai_rd",
    code: "AIRD",
    name: "AI Research & Development",
    nameBn: "এআই গবেষণা ও উন্নয়ন",
    headSpecialist: "research_agent & knowledge_curator",
    summary: "Multi-provider AI routing, model health, voice engines, agent skill registry & MCP tools.",
    activeTasks: 2,
    pendingApprovals: 0,
    health: "optimal",
    kpis: [
      { label: "Configured Providers", value: 8 },
      { label: "Active Skills", value: 14 },
      { label: "GPU Need", value: "0 (CPU-safe)" },
    ],
    quickActions: [
      { id: "benchmark_models", label: "Benchmark Active Models", labelBn: "মডেল পারফরম্যান্স যাচাই করো", risk: "L0" },
      { id: "scan_skill_catalog", label: "Scan Skill Registry", labelBn: "স্কিল রেজিস্ট্রি স্ক্যান করো", risk: "L0" },
    ],
  },
  {
    id: "marketing",
    code: "MKT",
    name: "Marketing Department",
    nameBn: "মার্কেটিং ও গ্রোথ",
    headSpecialist: "marketing_growth_agent",
    summary: "Campaign performance, SEO & AI search visibility (AEO), content calendar & social channels.",
    activeTasks: 1,
    pendingApprovals: 0,
    health: "active",
    kpis: [
      { label: "SEO Readiness Score", value: "92/100" },
      { label: "Scheduled Posts", value: 5 },
      { label: "Connected Socials", value: 4 },
    ],
    quickActions: [
      { id: "run_aeo_audit", label: "Run AI Readiness Audit", labelBn: "এআই সার্চ ভিজিবিলিটি অডিট চালাও", risk: "L0" },
      { id: "generate_social_brief", label: "Plan Social Content", labelBn: "সোশ্যাল কন্টেন্ট প্ল্যান করো", risk: "L1" },
    ],
  },
  {
    id: "communication",
    code: "COMM",
    name: "Communication Center",
    nameBn: "যোগাযোগ কেন্দ্র",
    headSpecialist: "communication_inbox_agent",
    summary: "Unified Inbox, Email, SMS, WhatsApp Business, live visitor support desk & delivery tracking.",
    activeTasks: 2,
    pendingApprovals: 0,
    health: "optimal",
    kpis: [
      { label: "Inbound Enquiries", value: 12 },
      { label: "Email Delivery Rate", value: "99.4%" },
      { label: "SMS Failover", value: "Active" },
    ],
    quickActions: [
      { id: "check_inbox", label: "Inspect Inbound Messages", labelBn: "নতুন মেসেজগুলো পরীক্ষা করো", risk: "L0" },
      { id: "test_email_router", label: "Test Email Transport", labelBn: "ইমেইল ট্রান্সপোর্ট পরীক্ষা করো", risk: "L0" },
    ],
  },
  {
    id: "education",
    code: "EDU",
    name: "Education Department",
    nameBn: "শিক্ষা ও প্রশিক্ষণ বিভাগ",
    headSpecialist: "education_research_agent",
    summary: "Course operations, student enrollment, academic inquiry routing & student query support.",
    activeTasks: 3,
    pendingApprovals: 0,
    health: "active",
    kpis: [
      { label: "Enrolled Students", value: 340 },
      { label: "Active Courses", value: 6 },
      { label: "Student Query Queue", value: 0 },
    ],
    quickActions: [
      { id: "student_queries_report", label: "Review Student Inquiries", labelBn: "স্টুডেন্টদের প্রশ্ন পর্যালোচনা করো", risk: "L0" },
      { id: "course_progress_summary", label: "Summarize Course Progress", labelBn: "কোর্সের অগ্রগতি সামারি করো", risk: "L0" },
    ],
  },
  {
    id: "media",
    code: "MEDIA",
    name: "Media Production Studio",
    nameBn: "মিডিয়া প্রোডাকশন স্টুডিও",
    headSpecialist: "media_production_agent",
    summary: "GPU-free image & video asset preparation, short-form SRT clipping, subtitles & audio processing.",
    activeTasks: 1,
    pendingApprovals: 0,
    health: "optimal",
    kpis: [
      { label: "CPU Image Engine", value: "Sharp (Local)" },
      { label: "Shortform Planner", value: "Active" },
      { label: "Asset Queue", value: "Idle" },
    ],
    quickActions: [
      { id: "plan_shortform_clips", label: "Plan Shortform Video Clips", labelBn: "শর্টফর্ম ভিডিও ক্লিপ প্ল্যান করো", risk: "L0" },
      { id: "optimize_images", label: "Optimize Asset Images", labelBn: "মিডিয়া ইমেজ অপটিমাইজ করো", risk: "L1" },
    ],
  },
  {
    id: "infrastructure",
    code: "INFRA",
    name: "Infrastructure & Operations",
    nameBn: "ইনফ্রাস্ট্রাকচার ও অপারেশনস",
    headSpecialist: "infrastructure_ops_agent",
    summary: "Server health, Next.js 16 runtime, CPU/RAM telemetry, database connectivity & SSL monitoring.",
    activeTasks: 1,
    pendingApprovals: 0,
    health: "optimal",
    kpis: [
      { label: "Server Uptime", value: "99.98%" },
      { label: "Database Status", value: "Connected" },
      { label: "Memory Usage", value: "Healthy" },
    ],
    quickActions: [
      { id: "health_ping", label: "Ping Subsystem Health", labelBn: "সিস্টেম হেলথ চেক করো", risk: "L0" },
      { id: "inspect_telemetry", label: "Inspect Resource Telemetry", labelBn: "রিসোর্স টেলিমেট্রি পরীক্ষা করো", risk: "L0" },
    ],
  },
  {
    id: "security",
    code: "SEC",
    name: "Security & Governance",
    nameBn: "নিরাপত্তা ও গভর্ন্যান্স",
    headSpecialist: "security_governance_agent",
    summary: "CAGE governance engine, single-use execution seals, audit logs, risk levels (L0-L4) & emergency stop.",
    activeTasks: 1,
    pendingApprovals: 0,
    health: "optimal",
    kpis: [
      { label: "Emergency Stop", value: "Normal (Disarmed)" },
      { label: "Audit Log Chain", value: "Intact" },
      { label: "Risk Policy", value: "L0-L4 Enforced" },
    ],
    quickActions: [
      { id: "inspect_audit_logs", label: "Inspect Audit Trail", labelBn: "অডিট ট্রেইল পরীক্ষা করো", risk: "L0" },
      { id: "verify_security_invariants", label: "Verify Security Invariants", labelBn: "সিকিউরিটি পলিসি যাচাই করো", risk: "L0" },
    ],
  },
];
