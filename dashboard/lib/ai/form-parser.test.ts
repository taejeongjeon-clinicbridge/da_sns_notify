import { describe, expect, it } from 'vitest';
import { AiError, AI_TOTAL_TIMEOUT_MS, parseWithin, type FormParser } from './form-parser';

describe('parseWithin', () => {
  it('1. 파서의 답을 그대로 돌려주고 기본 시간 한도는 20초다', async () => {
    const answer = { layout: 'free' };
    const parser: FormParser = { async parse() { return answer; } };
    expect(AI_TOTAL_TIMEOUT_MS).toBe(20_000);
    await expect(parseWithin(parser, '')).resolves.toBe(answer);
  });

  it('2. 신호를 듣지 않는 파서도 제한 시간에 끝나고 신호를 끊는다', async () => {
    let received: AbortSignal | undefined;
    const parser: FormParser = {
      parse(_text, { signal }) {
        received = signal;
        return new Promise(() => {});
      },
    };
    await expect(parseWithin(parser, '', 20)).rejects.toMatchObject({ code: 'AI_TIMEOUT' });
    expect(received?.aborted).toBe(true);
  });

  it('3. 신호를 받고 오류를 내는 파서도 시간 초과로 끝난다', async () => {
    const parser: FormParser = {
      parse(_text, { signal }) {
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('transport aborted')), { once: true });
        });
      },
    };
    await expect(parseWithin(parser, '', 20)).rejects.toMatchObject({ code: 'AI_TIMEOUT' });
  });

  it('4. 일반 오류는 원문을 뺀 오류로 바꾸고 AiError는 유지한다', async () => {
    const parser: FormParser = {
      async parse() { throw new Error('400: SARAH JOHNSON 95/03/14'); },
    };
    await expect(parseWithin(parser, '')).rejects.toSatisfy((error: AiError) => {
      expect(error).toBeInstanceOf(AiError);
      expect(error).toMatchObject({ code: 'AI_FAILED', message: 'AI_FAILED' });
      expect(error).not.toHaveProperty('cause');
      expect(error.stack).not.toContain('SARAH');
      return true;
    });

    const badOutput = new AiError('AI_BAD_OUTPUT');
    await expect(parseWithin({ async parse() { throw badOutput; } }, '')).rejects.toBe(badOutput);
  });
});
