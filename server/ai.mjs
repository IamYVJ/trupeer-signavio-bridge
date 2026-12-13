// Turns a free-form walkthrough transcript into SOP lines that src/core/sop.ts understands.
// Needs ANTHROPIC_API_KEY in .env. The key stays on this machine; the browser never sees it.
import './signavio.mjs'; // loads .env as a side effect

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';

export const available = () => Boolean(process.env.ANTHROPIC_API_KEY);

const SYSTEM = `You convert a spoken or written walkthrough of a business process into a clean SOP, one step per line.
Rules:
- Output ONLY the steps, no title, no commentary, no markdown.
- One step per line, numbered "1. ", "2. " ... Each step is a short imperative phrase (max 10 words), e.g. "Create purchase requisition".
- Drop filler, greetings, opinions and repeated statements. Merge duplicates.
- A decision becomes one line: "If <condition> then <step> else <step>". The "else" part is optional. Keep each branch to a single short step.
- Steps done at the same time become one line: "In parallel: <step>; <step>".
- Keep the order the speaker implies. Do not invent steps that were not mentioned.`;

export async function transcriptToSop(transcript) {
  if (!available()) throw new Error('No ANTHROPIC_API_KEY in .env yet');
  const text = String(transcript || '').trim();
  if (text.length < 20) throw new Error('Transcript is too short');
  if (text.length > 60000) throw new Error('Transcript is too long (max 60,000 characters)');
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 2000,
      system: SYSTEM,
      messages: [{ role: 'user', content: `Transcript:\n\n${text}` }],
    }),
    signal: AbortSignal.timeout(60000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`AI request failed (${res.status}): ${body?.error?.message || 'unknown error'}`);
  const out = (body.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
  if (!out) throw new Error('The AI returned no steps');
  return { sop: out, model: MODEL };
}
