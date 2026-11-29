import { afterEach, describe, expect, it, vi } from 'vitest';
import { createZaiChatCompletion } from '../../mini-services/messaging-channel/src/lib/zai-client';

const originalZaiApiKey = process.env.ZAI_API_KEY;
const originalUmcAiModel = process.env.UMC_AI_MODEL;

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

afterEach(() => {
  vi.restoreAllMocks();
  restoreEnv('ZAI_API_KEY', originalZaiApiKey);
  restoreEnv('UMC_AI_MODEL', originalUmcAiModel);
});

describe('Messaging Channel Z.AI client', () => {
  it('uses the fixed official endpoint and the normal ZAI_API_KEY without an SDK config file', async () => {
    process.env.ZAI_API_KEY = 'umc-unit-test-key';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ choices: [{ message: { content: 'হ্যালো' } }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const result = await createZaiChatCompletion({
      model: 'glm-test-model',
      messages: [
        { role: 'system', content: 'Translate the next message.' },
        { role: 'user', content: 'Hello' },
      ],
      temperature: 0.1,
    });

    expect(result.choices?.[0]?.message?.content).toBe('হ্যালো');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://open.bigmodel.cn/api/paas/v4/chat/completions');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer umc-unit-test-key');
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: 'glm-test-model',
      temperature: 0.1,
      messages: [
        { role: 'system', content: 'Translate the next message.' },
        { role: 'user', content: 'Hello' },
      ],
    });
  });

  it('uses UMC_AI_MODEL when the caller does not specify a model', async () => {
    process.env.ZAI_API_KEY = 'umc-unit-test-key';
    process.env.UMC_AI_MODEL = 'glm-configured-model';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    await createZaiChatCompletion({ messages: [{ role: 'user', content: 'ping' }] });

    expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body)).model).toBe('glm-configured-model');
  });
});
