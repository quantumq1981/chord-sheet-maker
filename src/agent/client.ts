// client.ts — the Ask agent's transport: the Messages API, called from this browser
// with the user's own key through the official SDK (Phase W5 part 2).
//
// The SDK is loaded on first use (dynamic import), so the app's first load doesn't
// carry it. `dangerouslyAllowBrowser` is right here and only here: the key is the
// user's own, typed into this browser, and goes nowhere but api.anthropic.com.

import type Anthropic from '@anthropic-ai/sdk';
import type { AgentReply, AgentTransport } from './agent';
import type { AgentModelId } from './aiSettings';
import { SYSTEM_PROMPT } from './prompt';
import { TOOL_DEFS } from './tools';

type Sdk = typeof import('@anthropic-ai/sdk');
let sdk: Sdk | null = null;

async function loadSdk(): Promise<Sdk> {
  sdk ??= await import('@anthropic-ai/sdk');
  return sdk;
}

/** Models that take the server-side refusal fallback (Haiku has none). */
const FALLBACK_MODELS: readonly AgentModelId[] = ['claude-opus-5-5', 'claude-sonnet-5-5'];
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/** A transport for `runAgent`. */
export async function createTransport(apiKey: string, model: AgentModelId): Promise<AgentTransport> {
  const { default: AnthropicClient } = await loadSdk();
  const client = new AnthropicClient({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
  const fallback = FALLBACK_MODELS.includes(model);
  return async (messages, signal): Promise<AgentReply> => {
    const params: Anthropic.Beta.MessageCreateParamsNonStreaming = {
      model,
      max_tokens: 16000,
      system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
      tools: TOOL_DEFS,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium' },
      messages,
      ...(fallback ? { betas: [FALLBACK_BETA], fallbacks: 'default' as const } : {}),
    };
    const res = await client.beta.messages.create(params, { signal });
    return { content: res.content, stop_reason: res.stop_reason };
  };
}

/** HTTP status → the sentence a user can act on. */
export function statusSentence(status: number | undefined, message = ''): string {
  switch (status) {
    case 400: return `Claude couldn't take this request${message ? `: ${message}` : '.'}`;
    case 401: return 'That API key wasn\'t accepted. Check it in Ask → Key and model.';
    case 402: return 'Your Claude account is out of credit. Add some in the Claude Console.';
    case 403: return 'This API key isn\'t allowed to use that model. Pick another model or check the key.';
    case 404: return 'That model isn\'t available to this key. Pick another model.';
    case 413: return 'This score is too big to send in one request.';
    case 429: return 'Too many requests at once for this key. Wait a moment and ask again.';
    case 500: case 502: case 503: case 504: case 529:
      return 'Claude is busy right now. Ask again in a moment.';
    default: return message ? `Claude couldn't answer: ${message}` : 'Claude couldn\'t answer.';
  }
}

/** Any error the transport throws → a sentence (typed SDK errors, most specific first). */
export function describeApiError(e: unknown): string {
  const s = sdk;
  if (s) {
    if (e instanceof s.APIConnectionError) return 'Couldn\'t reach Claude. Check the connection and ask again.';
    if (e instanceof s.APIError) return statusSentence(e.status, cleanMessage(e.message));
  }
  return e instanceof Error ? e.message : 'Claude couldn\'t answer.';
}

/** The SDK's message carries the status and raw JSON; keep the human part. */
function cleanMessage(m: string): string {
  const inner = /"message"\s*:\s*"([^"]+)"/.exec(m);
  return (inner ? inner[1] : m.replace(/^\d{3}\s*/, '')).slice(0, 200);
}
