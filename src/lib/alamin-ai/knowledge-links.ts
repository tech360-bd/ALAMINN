/**
 * Curated knowledge-link catalog for the public 3D AI assistant.
 *
 * Source: owner-provided link list (2026-12-13), deduplicated and categorized.
 * Names/categories are derived from the URLs themselves; no capabilities are
 * claimed beyond what the linked project names state. The public chat route
 * searches this catalog and may cite matching links; it must not invent
 * results for projects not listed here.
 */

export type KnowledgeLinkCategory =
  | "AI Agents & Automation"
  | "3D, Avatar & Video"
  | "Music & Audio AI"
  | "Emotion & Multimodal"
  | "Mobile & On-device AI"
  | "CRM & No-Code Platforms"
  | "Email, SMS & Messaging"
  | "Server & Infrastructure"
  | "Web UI & Dashboards"
  | "Free APIs & Local LLMs"
  | "AI Skills, Builders & Coding Agents"
  | "Security & Recon"
  | "Research & Data";

export interface KnowledgeLink {
  name: string;
  url: string;
  category: KnowledgeLinkCategory;
}

// [name, url, category] — deduplicated from the owner's list.
const RAW: Array<[string, string, KnowledgeLinkCategory]> = [
  // AI Agents & Automation
  ["YouTube Agent Skill", "https://github.com/Jakeschincariol/youtube-agent-skill", "AI Agents & Automation"],
  ["Marketing Engineering Skills", "https://github.com/Ryze-AI-Adgent/marketing-engineering-skills", "AI Agents & Automation"],
  ["OptiFeed Radar", "https://github.com/optifeed/optifeed-radar", "AI Agents & Automation"],
  ["Firecrawl", "https://github.com/firecrawl/firecrawl", "AI Agents & Automation"],
  ["Firecrawl Org", "https://github.com/orgs/firecrawl/repositories", "AI Agents & Automation"],
  ["Fullstack LangGraph Next.js Agent", "https://github.com/agentailor/fullstack-langgraph-nextjs-agent", "AI Agents & Automation"],
  ["Human-in-the-Loop MCP Server", "https://github.com/GongRzhe/Human-In-the-Loop-MCP-Server", "AI Agents & Automation"],
  ["Remote MCP Server with Auth", "https://github.com/GongRzhe/remote-mcp-server-with-auth", "AI Agents & Automation"],
  ["GongRzhe MCP Servers", "https://github.com/GongRzhe/servers", "AI Agents & Automation"],
  ["Hindsight (EfficientStreet)", "https://github.com/EfficientStreet/hindsight", "AI Agents & Automation"],
  ["ResearStudio", "https://github.com/dornenkrone/ResearStudio", "AI Agents & Automation"],
  ["Mynah", "https://github.com/honwee/mynah", "AI Agents & Automation"],
  ["Mynah dsh Plugin", "https://github.com/honwee/dsh-plugin-mynah", "AI Agents & Automation"],
  ["Honwee Repositories", "https://github.com/honwee?tab=repositories", "AI Agents & Automation"],
  ["Pro Pentagi AI Agents System", "https://github.com/codebuilder0101/pro-pentagi-AI-Agents-system", "AI Agents & Automation"],
  ["Ruflo (ruvnet)", "https://github.com/ruvnet/ruflo", "AI Agents & Automation"],
  ["ruvnet Org", "https://github.com/ruvnet?tab=repositories", "AI Agents & Automation"],
  ["ODS (Osmantic)", "https://github.com/Osmantic/ODS", "AI Agents & Automation"],
  ["LibreChat", "https://github.com/LibreChat-AI/LibreChat", "AI Agents & Automation"],
  ["LibreChat-AI Org", "https://github.com/orgs/LibreChat-AI/repositories", "AI Agents & Automation"],
  ["Monid AI Org", "https://github.com/orgs/monid-ai/repositories", "AI Agents & Automation"],
  ["Temporal.io Org", "https://github.com/orgs/temporalio/repositories", "AI Agents & Automation"],
  ["CopilotKit Org", "https://github.com/orgs/CopilotKit/repositories", "AI Agents & Automation"],
  ["Mininglamp-OSS Org", "https://github.com/orgs/Mininglamp-OSS/repositories", "AI Agents & Automation"],
  ["Octo Channel Gateway", "https://github.com/Mininglamp-OSS/octo-channel-gateway", "AI Agents & Automation"],
  ["Octo Adapters", "https://github.com/Mininglamp-OSS/octo-adapters", "AI Agents & Automation"],
  ["Video SDK Docs", "https://docs.videosdk.live", "AI Agents & Automation"],
  ["Cross-Platform LLM Client", "https://github.com/orailnoor/cross-platform-llm-client", "AI Agents & Automation"],
  // 3D, Avatar & Video
  ["HunyuanVideo Search", "https://github.com/search?q=HunyuanVideo&type=repositories&p=1", "3D, Avatar & Video"],
  ["UniRL (Tencent Hunyuan)", "https://github.com/Tencent-Hunyuan/UniRL", "3D, Avatar & Video"],
  ["Tencent Hunyuan Org", "https://github.com/orgs/Tencent-Hunyuan/repositories", "3D, Avatar & Video"],
  ["HunyuanWorld Voyager", "https://github.com/Tencent-Hunyuan/HunyuanWorld-Voyager", "3D, Avatar & Video"],
  ["Cog Hunyuan Avatar", "https://github.com/zsxkib/cog-Hunyuan-Avatar", "3D, Avatar & Video"],
  ["AI Avatar System (PunithVT)", "https://github.com/PunithVT/ai-avatar-system", "3D, Avatar & Video"],
  ["MobilePoser", "https://github.com/SPICExLAB/MobilePoser", "3D, Avatar & Video"],
  ["Semantic Realtime Camera Style Transfer", "https://github.com/AlbertPi-Git/Semantic-Recognized-Realtime-Camera-Style-Transfer", "3D, Avatar & Video"],
  ["Loomkin", "https://github.com/pass-agent/loomkin", "3D, Avatar & Video"],
  // Music & Audio AI
  ["YuE Music Generation", "https://github.com/multimodal-art-projection/YuE", "Music & Audio AI"],
  ["Music Generation with DL", "https://github.com/umbrellabeach/music-generation-with-DL", "Music & Audio AI"],
  ["Awesome AI Music Generation", "https://github.com/Curated-Awesome-Lists/awesome-ai-music-generation", "Music & Audio AI"],
  ["ACE-Step 1.5", "https://github.com/ACE-Music/ACE-Step-1.5", "Music & Audio AI"],
  ["Nexior (AceDataCloud)", "https://github.com/AceDataCloud/Nexior", "Music & Audio AI"],
  ["Suno API", "https://github.com/gcui-art/suno-api", "Music & Audio AI"],
  ["HeartMuLa Studio", "https://github.com/fspecii/HeartMuLa-Studio", "Music & Audio AI"],
  ["NotaGen", "https://github.com/ElectricAlexis/NotaGen", "Music & Audio AI"],
  ["HeartLib", "https://github.com/HeartMuLa/heartlib", "Music & Audio AI"],
  ["Octo Speech", "https://github.com/Mininglamp-OSS/octo-speech", "Music & Audio AI"],
  ["Whisper.cpp (UnslothAI)", "https://github.com/unslothai/whisper.cpp", "Music & Audio AI"],
  // Emotion & Multimodal
  ["Human Emotion Detection (WApPS)", "https://github.com/PankajMahanto/Human_Emotion_Detection_WAPPS", "Emotion & Multimodal"],
  ["Real-Time Emotion Music Player", "https://github.com/shahnitav/Real-Time-Emotion-Recognition-Based-Music-Player", "Emotion & Multimodal"],
  ["Emotion Detection (atulapra)", "https://github.com/atulapra/Emotion-detection", "Emotion & Multimodal"],
  ["Jonathon Tompson Repos", "https://github.com/jonathantompson?tab=repositories", "Emotion & Multimodal"],
  // Mobile & On-device AI
  ["PocketPal AI", "https://github.com/a-ghorbani/pocketpal-ai", "Mobile & On-device AI"],
  ["Hypit AI", "https://github.com/hypit-ai/hypit", "Mobile & On-device AI"],
  ["Automotive Design Compose", "https://github.com/google/automotive-design-compose", "Mobile & On-device AI"],
  ["VideoSDK RTC React Native Example", "https://github.com/videosdk-live/videosdk-rtc-react-native-sdk-example", "Mobile & On-device AI"],
  // CRM & No-Code Platforms
  ["NocoBase Org", "https://github.com/orgs/nocobase/repositories", "CRM & No-Code Platforms"],
  ["NocoCRM", "https://github.com/nocobase/NocoCRM", "CRM & No-Code Platforms"],
  ["Postmill App", "https://github.com/postmill-ai/postmill-app", "CRM & No-Code Platforms"],
  // Email, SMS & Messaging
  ["OpenSMS (amjiddader)", "https://github.com/amjiddader/opensms", "Email, SMS & Messaging"],
  ["HTTPS Portal", "https://github.com/SteveLTN/https-portal", "Email, SMS & Messaging"],
  ["cpp-httplib", "https://github.com/yhirose/cpp-httplib", "Email, SMS & Messaging"],
  ["SMS API (Domovina)", "https://sms-api.domovina.ai/index.html", "Email, SMS & Messaging"],
  ["Android SMS Gateway", "https://github.com/capcom6/android-sms-gateway", "Email, SMS & Messaging"],
  ["OpenSMS Search", "https://github.com/search?q=opensms&type=repositories", "Email, SMS & Messaging"],
  ["OpenSMS (daslearning)", "https://github.com/daslearning-org/OpenSMS", "Email, SMS & Messaging"],
  ["SignuDoc", "https://github.com/NYLLON-SOFTWARE/SignuDoc", "Email, SMS & Messaging"],
  ["Plunk", "https://github.com/nexusrun/plunk", "Email, SMS & Messaging"],
  ["VoIP (0perationPrivacy)", "https://github.com/0perationPrivacy/VoIP", "Email, SMS & Messaging"],
  ["React Email Editor", "https://github.com/unlayer/react-email-editor", "Email, SMS & Messaging"],
  ["Check If Email Exists", "https://github.com/reacherhq/check-if-email-exists", "Email, SMS & Messaging"],
  ["Node.js Email", "https://github.com/nodejs/email", "Email, SMS & Messaging"],
  ["Cloud-Mail", "https://github.com/maillab/cloud-mail", "Email, SMS & Messaging"],
  ["FairEmail", "https://github.com/M66B/FairEmail", "Email, SMS & Messaging"],
  ["Telegram MCP", "https://github.com/AnubhavChaturvedi-GitHub/telegram-mcp", "Email, SMS & Messaging"],
  // Server & Infrastructure
  ["Caddy Server", "https://github.com/caddyserver/caddy", "Server & Infrastructure"],
  ["Hugging Face Org", "https://github.com/orgs/huggingface/repositories", "Server & Infrastructure"],
  ["Hugging Face", "https://huggingface.co", "Server & Infrastructure"],
  ["FMHY Edit", "https://github.com/fmhy/edit", "Server & Infrastructure"],
  ["FMHY", "https://fmhy.net", "Server & Infrastructure"],
  ["SQL to ER", "https://github.com/ystemsrx/sql-to-ER", "Server & Infrastructure"],
  ["RVM (ruvnet)", "https://github.com/ruvnet/rvm", "Server & Infrastructure"],
  ["Node.js Org", "https://github.com/orgs/nodejs/repositories", "Server & Infrastructure"],
  // Web UI & Dashboards
  ["Mongoku (Hugging Face)", "https://github.com/huggingface/Mongoku", "Web UI & Dashboards"],
  ["Dashboard Design Skill", "https://github.com/abdiraimov-otabek/dashboard-design-skill", "Web UI & Dashboards"],
  // Free APIs & Local LLMs
  ["Awesome Free LLM APIs", "https://github.com/open-free-llm-api/awesome-freellm-apis", "Free APIs & Local LLMs"],
  ["CodeBurn", "https://github.com/getagentseal/codeburn", "Free APIs & Local LLMs"],
  ["LM Studio", "https://lmstudio.ai", "Free APIs & Local LLMs"],
  ["FreeModel", "https://freemodel.in", "Free APIs & Local LLMs"],
  ["OmniGet", "https://github.com/tonhowtf/omniget", "Free APIs & Local LLMs"],
  ["Omnivore", "https://github.com/omnivore-app/omnivore", "Free APIs & Local LLMs"],
  ["Omni (alyssaxuu)", "https://github.com/alyssaxuu/omni", "Free APIs & Local LLMs"],
  ["Chantan Studio", "https://chantan.studio", "Free APIs & Local LLMs"],
  ["Free Claude Code", "https://github.com/Alishahryar1/free-claude-code", "Free APIs & Local LLMs"],
  ["ElevenLabs Org", "https://github.com/orgs/elevenlabs/repositories", "Free APIs & Local LLMs"],
  ["UnslothAI Org", "https://github.com/orgs/unslothai/repositories", "Free APIs & Local LLMs"],
  ["OmniRoute (Cheaper Inference)", "https://github.com/cheaper-inference/OmniRoute", "Free APIs & Local LLMs"],
  // AI Skills, Builders & Coding Agents
  ["Building a Coding Agent from Scratch", "https://github.com/itsdecodingai/building-a-coding-agent-from-scratch-course", "AI Skills, Builders & Coding Agents"],
  ["Tessera", "https://github.com/Kushaal-k/Tessera", "AI Skills, Builders & Coding Agents"],
  ["Claude Code UI", "https://github.com/siteboon/claudecodeui", "AI Skills, Builders & Coding Agents"],
  ["Claude DevTools", "https://github.com/matt1398/claude-devtools", "AI Skills, Builders & Coding Agents"],
  ["Claude Video Effects", "https://github.com/Vibha-Ramprakash/claude-video-effects", "AI Skills, Builders & Coding Agents"],
  ["Code-Sync", "https://github.com/sahilatahar/Code-Sync", "AI Skills, Builders & Coding Agents"],
  ["Mini NanoGPT", "https://github.com/ystemsrx/mini-nanoGPT", "AI Skills, Builders & Coding Agents"],
  ["Anubhav Chaturvedi Repos", "https://github.com/AnubhavChaturvedi-GitHub?tab=repositories", "AI Skills, Builders & Coding Agents"],
  // Security & Recon
  ["REngine", "https://github.com/yogeshojha/rengine", "Security & Recon"],
  ["REngine Wiki/Install", "https://rengine.wiki/install/quick", "Security & Recon"],
  // Research & Data
  ["Federated Learning for Human Mobility", "https://github.com/alexcaselli/Federated-Learning-for-Human-Mobility-Models", "Research & Data"],
];

export const KNOWLEDGE_LINKS: KnowledgeLink[] = RAW.map(([name, url, category]) => ({ name, url, category }));

export const KNOWLEDGE_CATEGORIES: KnowledgeLinkCategory[] = Array.from(
  new Set(KNOWLEDGE_LINKS.map((l) => l.category)),
);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);
}

/**
 * Keyword search over the catalog. Scoring: name hits weigh most, then
 * category, then URL. Returns links sorted by relevance (score > 0 only).
 */
export function searchKnowledgeLinks(query: string, limit = 5): KnowledgeLink[] {
  const terms = tokenize(query);
  if (!terms.length) return [];
  const scored: Array<{ link: KnowledgeLink; score: number }> = [];
  for (const link of KNOWLEDGE_LINKS) {
    const nameTokens = tokenize(link.name);
    const catTokens = tokenize(link.category);
    const urlTokens = tokenize(link.url);
    let score = 0;
    for (const term of terms) {
      if (nameTokens.some((t) => t.includes(term) || term.includes(t))) score += 3;
      if (catTokens.some((t) => t.includes(term) || term.includes(t))) score += 2;
      if (urlTokens.some((t) => t.includes(term) || term.includes(t))) score += 1;
    }
    if (score > 0) scored.push({ link, score });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, limit))
    .map((s) => s.link);
}
