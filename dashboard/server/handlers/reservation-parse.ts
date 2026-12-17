import { markCallOk, takeCall, type CallLimit, type NewCall } from '@/db/repos/ai-calls';
import { listPriceItems } from '@/db/repos/price-items';
import { kstDateOf } from '@/domain/kst';
import { postProcess, type ParsedForm } from '@/domain/parse-post';
import { matchItems } from '@/domain/price-match';
import type { Item } from '@/domain/schemas/reservation';
import { formParser } from '@/lib/ai';
import { AiError, parseWithin, type AiErrorCode, type FormParser } from '@/lib/ai/form-parser';
import { log } from '@/lib/log';
import { appError, rateLimited } from '@/server/errors';
import type { Ctx } from '@/server/http';

export const AI_CALL_LIMITS: CallLimit[] = [
  { windowMs: 60_000, max: 20 },
  { windowMs: 86_400_000, max: 300 },
];

export type ParseResponse = ParsedForm & { itemsDraft: Item[] };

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
    let parsed: ParsedForm;
    try {
      parsed = postProcess(raw, text, today);
    } catch {
      unavailable('AI_BAD_OUTPUT');
    }

    try {
      await markCallOk(ctx.db, call.id);
    } catch {
      log.warn({ code: 'AI_CALL_NOT_MARKED' });
    }

    const { concerns, preferred } = parsed.fields;
    const bookingMonth = (preferred[0].date ?? today).slice(0, 7);
    const itemsDraft = concerns.trim()
      ? matchItems(concerns, await listPriceItems(ctx.db), bookingMonth)
      : [];
    return { ...parsed, itemsDraft };
  };
}

export const parseHandler = createParseHandler();
