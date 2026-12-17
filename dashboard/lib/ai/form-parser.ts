export interface FormParser {
  parse(text: string, opts: { signal: AbortSignal }): Promise<unknown>;
}

export type AiErrorCode = 'AI_NOT_CONFIGURED' | 'AI_TIMEOUT' | 'AI_FAILED' | 'AI_BAD_OUTPUT';

export class AiError extends Error {
  constructor(readonly code: AiErrorCode) {
    super(code);
    this.name = 'AiError';
  }
}

export const AI_TOTAL_TIMEOUT_MS = 20_000;

export async function parseWithin(parser: FormParser, text: string, ms = AI_TOTAL_TIMEOUT_MS): Promise<unknown> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new AiError('AI_TIMEOUT'));
      controller.abort();
    }, ms);
  });

  try {
    return await Promise.race([timeout, parser.parse(text, { signal: controller.signal })]);
  } catch (error) {
    if (error instanceof AiError) throw error;
    throw new AiError('AI_FAILED');
  } finally {
    clearTimeout(timer);
  }
}
