import type { ConversationTurn } from './protocol';

export class AssistantStartupTimeout extends Error {}

function pause(milliseconds: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, milliseconds);
    signal.addEventListener('abort', abort, { once: true });
  });
}

export async function postWhenReady(
  question: string, history: ConversationTurn[], signal: AbortSignal,
  onStarting: () => void, startupBudgetMs = 120_000,
) {
  const deadline = Date.now() + startupBudgetMs;
  const body = JSON.stringify({ question, history });
  while (true) {
    signal.throwIfAborted();
    const response = await fetch('/api/assistant', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal,
    });
    if (response.status !== 202) return response;

    const state = await response.json();
    if (state.status !== 'starting') throw new Error('Unexpected assistant response');
    // A 202 starting response confirms the proxy hasn't submitted this question.
    onStarting();
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new AssistantStartupTimeout();
    const retrySeconds = Number(response.headers.get('Retry-After')) || 3;
    await pause(Math.min(remaining, Math.max(1, retrySeconds) * 1000), signal);
    if (Date.now() >= deadline) throw new AssistantStartupTimeout();
  }
}
