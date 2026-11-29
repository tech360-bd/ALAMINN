import { config } from '../config';

const ZAI_CHAT_COMPLETIONS_URL = 'https://open.bigmodel.cn/api/paas/v4/chat/completions';
const ZAI_REQUEST_TIMEOUT_MS = 30_000;

export interface ZaiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ZaiChatCompletionOptions {
  model?: string;
  messages: ZaiChatMessage[];
  temperature?: number;
  max_tokens?: number;
  thinking?: { type: 'enabled' | 'disabled' };
}

export interface ZaiChatCompletion {
  choices?: Array<{ message?: { content?: string | null } }>;
}

/**
 * Use the fixed official Z.AI API when the normal environment credential is
 * present. Keep the platform SDK as an explicit compatibility fallback for
 * deployments that provision its documented .z-ai-config file instead.
 */
export async function createZaiChatCompletion(
  options: ZaiChatCompletionOptions
): Promise<ZaiChatCompletion> {
  const model = options.model ?? process.env.UMC_AI_MODEL ?? config.ai.model;
  const apiKey = process.env.ZAI_API_KEY?.trim();

  if (apiKey) {
    const response = await fetch(ZAI_CHAT_COMPLETIONS_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(ZAI_REQUEST_TIMEOUT_MS),
      body: JSON.stringify({ ...options, model }),
    });
    if (!response.ok) {
      // Do not include upstream response bodies; they can echo request data.
      throw new Error(`Z.AI chat request failed with HTTP ${response.status}.`);
    }
    return await response.json() as ZaiChatCompletion;
  }

  const { default: ZAI } = await import('z-ai-web-dev-sdk');
  const zai = await ZAI.create();
  return await zai.chat.completions.create({ ...options, model }) as ZaiChatCompletion;
}
