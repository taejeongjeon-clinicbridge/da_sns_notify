import { markCallOk, takeCall, type CallLimit, type NewCall } from '@/db/repos/ai-calls';
import { listPriceItems } from '@/db/repos/price-items';
import { kstDateOf } from '@/domain/kst';
import { postProcess, type ParsedForm } from '@/domain/parse-post';
import { matchItems } from '@/domain/price-match';
import type { ParseResponse } from '@/domain/parse-post';
import { formParser } from '@/lib/ai';
import { AiError, parseWithin, type AiErrorCode, type FormParser } from '@/lib/ai/form-parser';
import { log } from '@/lib/log';
import { appError, rateLimited } from '@/server/errors';
import type { Ctx } from '@/server/http';

export const AI_CALL_LIMITS: CallLimit[] = [
  { windowMs: 60_000, max: 20 },
  { windowMs: 86_400_000, max: 300 },
];

export type { ParseResponse } from '@/domain/parse-post';

function unavailable(code: AiErrorCode): never {
  log.error({ code });
  throw appError('AI_UNAVAILABLE');
}

export function createParseHandler(getParser: () => FormParser = formParser, timeoutMs?: number) {
  return async (ctx: Ctx, { text, source }: { text: string; source: NewCall['source'] }): Promise<ParseResponse> => {
    let parser: FormParser;
    try {
      parser = getParser();
    } catch {
      unavailable('AI_NOT_CONFIGURED');
    }

    const call = await takeCall(ctx.db, {
      userId: ctx.identity.userId,
      at: ctx.now,
      source,
      charCount: text.length,
    }, AI_CALL_LIMITS);
    if ('waitMs' in call) throw rateLimited(call.waitMs / 1000);

    let raw: unknown;
    try {
      raw = await parseWithin(parser, text, timeoutMs);
    } catch (error) {
      unavailable(error instanceof AiError ? error.code : 'AI_FAILED');
    }

    const today = kstDateOf(ctx.now);
    let parsed: { form: ParsedForm; rawText?: string }[];
    try {
      const people = raw && typeof raw === 'object' && 'people' in raw ? raw.people : [raw];
      if (!Array.isArray(people) || !people.length || people.length > 20) throw new TypeError();
      const lines = text.split(/\r?\n/);
      parsed = people.map((person: unknown) => {
        if (people.length === 1) return { form: postProcess(person, text, today) };
        if (!person || typeof person !== 'object' || !('sourceLines' in person) ||
            !Array.isArray(person.sourceLines) || !person.sourceLines.length ||
            !person.sourceLines.every(n => Number.isInteger(n) && n >= 1 && n <= lines.length)) throw new TypeError();
        const selected = new Set(person.sourceLines);
        const rawText = lines.filter((_, i) => selected.has(i + 1)).join('\n');
        if (!rawText.trim()) throw new TypeError();
        return { form: postProcess(person, rawText, today), rawText };
      });
    } catch {
      unavailable('AI_BAD_OUTPUT');
    }

    try {
      await markCallOk(ctx.db, call.id);
    } catch {
      log.warn({ code: 'AI_CALL_NOT_MARKED' });
    }

    const prices = parsed.some(({ form }) => form.fields.concerns.trim()) ? await listPriceItems(ctx.db) : [];
    const [first, ...additional] = parsed.map(({ form, rawText }) => {
      const { concerns, preferred } = form.fields;
      const bookingMonth = (preferred[0].date ?? today).slice(0, 7);
      const itemsDraft = concerns.trim() && !form.flags.concerns ? matchItems(concerns, prices, bookingMonth) : [];
      return { ...form, itemsDraft, ...(rawText && { rawText }) };
    });
    return additional.length ? { ...first, additional } : first;
  };
}

export const parseHandler = createParseHandler();
