import { claimCache, digest, finishCache, readCache, releaseCache } from './cache.server';
import { completeSolution, questionIdentity, questionKey, type QuestionIdentity } from './policy';
import type { BatchResult, DppQuestion, SolutionItem } from '@/lib/dpp/schema';

type Ticket = { identity: QuestionIdentity; expected: number[]; expires: number };
type SavedSolution = { solution: SolutionItem; quality: 'model_generated' };

async function signingKey() {
  const secret = process.env['SUPABASE_SERVICE_ROLE_KEY'];
  if (!secret) throw new Error('Shared question saving is unavailable.');
  return crypto.subtle.importKey('raw', new TextEncoder().encode(`padhai-question-ticket-v1:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
function encode(value: unknown) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value))));
}
async function signTicket(ticket: Ticket) {
  const content = encode(ticket);
  const signature = await crypto.subtle.sign('HMAC', await signingKey(), new TextEncoder().encode(content));
  return `${content}.${Array.from(new Uint8Array(signature), n => n.toString(16).padStart(2, '0')).join('')}`;
}
export async function verifyQuestionTicket(value: unknown): Promise<Ticket | null> {
  if (typeof value !== 'string' || value.length > 18000) return null;
  const [content, signature] = value.split('.');
  if (!content || !signature || !/^[a-f0-9]{64}$/.test(signature)) return null;
  try {
    const bytes = new Uint8Array(signature.match(/../g)?.map(n => parseInt(n, 16)) ?? []);
    if (!await crypto.subtle.verify('HMAC', await signingKey(), bytes, new TextEncoder().encode(content))) return null;
    const ticket = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(content), c => c.charCodeAt(0)))) as Ticket;
    const identity = questionIdentity(ticket.identity);
    if (!identity || !Number.isFinite(ticket.expires) || ticket.expires < Date.now() || !Array.isArray(ticket.expected)) return null;
    return { identity, expected: ticket.expected, expires: ticket.expires };
  } catch { return null; }
}

export function identityFromQuestion(q: DppQuestion): QuestionIdentity | null {
  return questionIdentity({ text: q.questionText, options: q.options, kind: q.t, hasDiagram: q.hasDiagram });
}

// Called only on the server's own OCR result, never on browser-submitted question text.
export async function enrichQuestionCache(batch: BatchResult): Promise<BatchResult> {
  await Promise.all(batch.questions.map(async q => {
    const identity = identityFromQuestion(q);
    if (!identity) return;
    try {
      const key = await digest(questionKey(identity));
      const saved = await readCache<SavedSolution>('question', key);
      const s = saved?.solution;
      if (s && completeSolution(s, identity.kind) && (!q.a.length || JSON.stringify(q.a) === JSON.stringify(s.a))) {
        q.ownSolution = s.ownSolution; q.cn = s.cn; q.kp = s.kp; q.k = s.k; q.a = s.a;
      }
      q.cacheTicket = await signTicket({ identity, expected: q.a, expires: Date.now() + 86400000 });
    } catch { /* Cache failure must not discard extracted questions. */ }
  }));
  return batch;
}

export type QuestionClaim = { ticket: Ticket; key: string; token: string };
export async function reserveQuestion(value: unknown): Promise<{ solution?: SolutionItem; claim?: QuestionClaim; pending?: boolean }> {
  const ticket = await verifyQuestionTicket(value);
  if (!ticket) return {};
  const key = await digest(questionKey(ticket.identity));
  const saved = await readCache<SavedSolution>('question', key);
  if (saved && completeSolution(saved.solution, ticket.identity.kind) && (!ticket.expected.length || JSON.stringify(ticket.expected) === JSON.stringify(saved.solution.a))) return { solution: saved.solution };
  // A contradictory printed key needs a fresh solution, not an overwrite of the master.
  if (saved) return {};
  const token = await claimCache('question', key);
  return token ? { claim: { ticket, key, token } } : { pending: true };
}

export async function saveQuestionSolution(claim: QuestionClaim, solution: SolutionItem): Promise<void> {
  const identity = questionIdentity({ text: solution.questionText, options: solution.options, kind: claim.ticket.identity.kind, hasDiagram: solution.hasDiagram });
  // The solver must independently transcribe the same question before a shared write.
  if (!identity || questionKey(identity) !== questionKey(claim.ticket.identity) || !completeSolution(solution, identity.kind) || (claim.ticket.expected.length && JSON.stringify(claim.ticket.expected) !== JSON.stringify(solution.a))) {
    await releaseCache('question', claim.key, claim.token); return;
  }
  const { i, ownSolution, a, k, cn, kp } = solution;
  await finishCache('question', claim.key, claim.token, { solution: { i, ownSolution, a, k, cn, kp }, quality: 'model_generated' });
}
export async function releaseQuestion(claim: QuestionClaim) { await releaseCache('question', claim.key, claim.token); }