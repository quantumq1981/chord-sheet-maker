// agent.ts — the Ask agent's tool-use loop (Phase W5 part 2).
//
// One request = one run: the user's words plus the score summary go to Claude; each
// tool call it makes is parsed (tools.ts) and applied to a working copy of the score
// (commands.ts); each call's result — the op's sentence, or its refusal marked as an
// error — goes back so Claude can correct itself; the run ends when Claude answers
// without a tool call. The caller commits the final score as ONE undo step.
//
// Transport-agnostic and headless: `send` is injected (client.ts calls the Messages
// API from the browser; tests script replies). The conversation is append-only —
// each reply's content goes back unchanged, thinking blocks included.

import type Anthropic from '@anthropic-ai/sdk';
import type { Cursor, EditScore } from '../write/model';
import { applyCommand, type AgentState } from './commands';
import { scoreSummary } from './summary';
import { parseToolCall } from './tools';

/** Model round trips before a run gives up (each may carry several tool calls). */
export const MAX_TURNS = 10;
/** Longest request a user can send. */
export const MAX_PROMPT = 2000;

export type AgentMessage = Anthropic.Beta.BetaMessageParam;

/** What a transport returns: the reply's content blocks and why it stopped. */
export interface AgentReply {
  content: Anthropic.Beta.BetaContentBlock[];
  stop_reason: Anthropic.Beta.BetaStopReason | null;
}

export type AgentTransport = (messages: AgentMessage[], signal?: AbortSignal) => Promise<AgentReply>;

export interface AgentRun {
  score: EditScore;
  cursor: Cursor;
  /** What changed, in order, for the user (empty: nothing changed). */
  changes: string[];
  /** Claude's closing words (may be empty after an error). */
  reply: string;
  /** Why the run stopped early, as a sentence. Changes made before it are still in `score`. */
  error?: string;
  /** The user pressed Stop. */
  cancelled?: boolean;
}

export interface RunOptions {
  prompt: string;
  score: EditScore;
  cursor: Cursor;
  send: AgentTransport;
  signal?: AbortSignal;
  /** Turns a thrown transport error into a sentence (client.ts knows the API's errors). */
  describeError?: (e: unknown) => string;
}

type ToolUse = Extract<Anthropic.Beta.BetaContentBlock, { type: 'tool_use' }>;
const isToolUse = (b: Anthropic.Beta.BetaContentBlock): b is ToolUse => b.type === 'tool_use';

function textOf(content: Anthropic.Beta.BetaContentBlock[]): string {
  return content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(' ').replace(/\s+/g, ' ').trim();
}

/** The first message: the score as Claude reads it, then the request. */
export function firstMessage(prompt: string, score: EditScore, cursor: Cursor): AgentMessage {
  return {
    role: 'user',
    content: [{ type: 'text', text: `Score summary (JSON):\n${scoreSummary(score, cursor)}\n\nRequest: ${prompt.trim()}` }],
  };
}

const STOPPED: Partial<Record<string, string>> = {
  max_tokens: 'Claude\'s answer ran too long and was cut off. Try a shorter request.',
  refusal: 'Claude declined this request.',
  model_context_window_exceeded: 'This score is too long for Claude to read in one request.',
};

/** Run one request to the end. Never throws: problems come back as `error`. */
export async function runAgent(opts: RunOptions): Promise<AgentRun> {
  const prompt = opts.prompt.trim();
  let state: AgentState = { score: opts.score, cursor: opts.cursor };
  const changes: string[] = [];
  const finish = (reply: string, extra: Partial<AgentRun> = {}): AgentRun => {
    const cursor = state.focusBar === undefined ? state.cursor : { ...state.cursor, bar: state.focusBar, beat: 0 };
    return { score: state.score, cursor, changes, reply, ...extra };
  };
  if (!prompt) return finish('', { error: 'Type what Claude should write.' });
  if (prompt.length > MAX_PROMPT) return finish('', { error: `Keep the request under ${MAX_PROMPT} characters.` });

  const messages: AgentMessage[] = [firstMessage(prompt, opts.score, opts.cursor)];
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    if (opts.signal?.aborted) return finish('', { error: 'Stopped.', cancelled: true });
    let reply: AgentReply;
    try {
      reply = await opts.send(messages, opts.signal);
    } catch (e) {
      if (opts.signal?.aborted) return finish('', { error: 'Stopped.', cancelled: true });
      return finish('', { error: opts.describeError?.(e) ?? (e instanceof Error ? e.message : String(e)) });
    }
    messages.push({ role: 'assistant', content: reply.content });

    const stopped = reply.stop_reason ? STOPPED[reply.stop_reason] : undefined;
    if (stopped) return finish(textOf(reply.content), { error: stopped });
    if (reply.stop_reason === 'pause_turn') continue;

    const uses = reply.content.filter(isToolUse);
    if (!uses.length) return finish(textOf(reply.content));

    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const use of uses) {
      const parsed = parseToolCall(use.name, use.input);
      const outcome = parsed.ok ? applyCommand(state, parsed.cmd) : { ok: false as const, error: parsed.error };
      if (outcome.ok) {
        state = outcome.state;
        if (outcome.change) changes.push(outcome.change);
        results.push({ type: 'tool_result', tool_use_id: use.id, content: outcome.result });
      } else {
        results.push({ type: 'tool_result', tool_use_id: use.id, content: `${outcome.error} Nothing was changed by this call.`, is_error: true });
      }
    }
    messages.push({ role: 'user', content: results });
  }
  return finish('', { error: `Claude took more than ${MAX_TURNS} steps and was stopped.` });
}

/** The toast after a run that changed something: Claude's words, else the changes. */
export function runSummary(run: AgentRun): string {
  if (run.reply) return run.reply;
  if (!run.changes.length) return 'Nothing was changed.';
  return run.changes.length === 1 ? run.changes[0] : `${run.changes[0]} And ${run.changes.length - 1} more ${run.changes.length === 2 ? 'change' : 'changes'}.`;
}
