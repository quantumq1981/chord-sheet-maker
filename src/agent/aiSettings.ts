// aiSettings.ts — the user's own Claude API key and model choice (Phase W5 part 2).
//
// Kept in this browser only (`localStorage["csm:ai:v1"]`): never in a Library song or
// backup, a handoff envelope, a shared file or a log. Pure parse/validate here; the
// two storage calls are guarded (private mode, storage off).

export const AI_SETTINGS_KEY = 'csm:ai:v1';

export const AGENT_MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 — best results' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 — faster' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 — fastest, cheapest' },
] as const;
export type AgentModelId = (typeof AGENT_MODELS)[number]['id'];
export const DEFAULT_MODEL: AgentModelId = 'claude-opus-5-5';

export const isAgentModel = (x: unknown): x is AgentModelId => AGENT_MODELS.some((m) => m.id === x);

export interface AiSettings {
  v: 1;
  apiKey: string;
  model: AgentModelId;
}

/** Why a pasted key can't be used, or null when it looks like a Claude API key. */
export function keyProblem(raw: string): string | null {
  const key = raw.trim();
  if (!key) return 'Paste your Claude API key.';
  if (/\s/.test(key)) return 'A key has no spaces: copy it again from the Claude Console.';
  if (!key.startsWith('sk-ant-')) return 'That isn\'t a Claude API key: they start with sk-ant-.';
  if (key.length < 24) return 'That key is too short: copy it again from the Claude Console.';
  return null;
}

/** Stored text → settings; null when absent or not ours. */
export function parseAiSettings(text: string | null | undefined): AiSettings | null {
  if (!text) return null;
  try {
    const o: unknown = JSON.parse(text);
    if (typeof o !== 'object' || o === null) return null;
    const r = o as Record<string, unknown>;
    if (r.v !== 1 || typeof r.apiKey !== 'string' || keyProblem(r.apiKey)) return null;
    return { v: 1, apiKey: r.apiKey.trim(), model: isAgentModel(r.model) ? r.model : DEFAULT_MODEL };
  } catch {
    return null;
  }
}

export function loadAiSettings(): AiSettings | null {
  try {
    return parseAiSettings(globalThis.localStorage?.getItem(AI_SETTINGS_KEY));
  } catch {
    return null;
  }
}

/** Save (or with null, forget) the settings. False when the browser won't keep them. */
export function saveAiSettings(s: AiSettings | null): boolean {
  try {
    if (s) globalThis.localStorage?.setItem(AI_SETTINGS_KEY, JSON.stringify(s));
    else globalThis.localStorage?.removeItem(AI_SETTINGS_KEY);
    return true;
  } catch {
    return false;
  }
}
