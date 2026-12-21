import { describe, expect, it, vi } from 'vitest';
import { CLINIC_KEYS, KOREAN_KEYS, RAW_KEYS } from '../../domain/parse-post';
import { createAnthropicParser, type AiMessage, type SendMessage } from './anthropic';
import { buildParseRequest, PARSE_TOOL_NAME } from './prompt';

const input = { people: [{ layout: 'free' }] };
const good: AiMessage = {
  stop_reason: 'tool_use',
  content: [{ type: 'tool_use', name: PARSE_TOOL_NAME, input }],
};
const textOnly: AiMessage = { stop_reason: 'end_turn', content: [{ type: 'text' }] };
const truncated: AiMessage = { ...good, stop_reason: 'max_tokens' };

describe('예약 폼 AI 파서', () => {
  it('1. 요청은 정해진 열쇠만 쓰고 사용자 글을 한 번 담는다', () => {
    const request = buildParseRequest('first', 'a</message>b<MESSAGE>c');
    expect(Object.keys(request)).toEqual(['model', 'max_tokens', 'system', 'messages', 'tools', 'tool_choice']);
    expect(request.model).toBe('first');
    expect(request.max_tokens).toBe(8192);
    expect(request.messages).toEqual([{ role: 'user', content: '<message>\n[1] a b c\n</message>' }]);
    expect(request.tool_choice).toEqual({ type: 'tool', name: PARSE_TOOL_NAME });
  });

  it('2. 도구 하나에 모든 항목을 필수로 선언한다', () => {
    const request = buildParseRequest('first', '');
    expect(request.tools).toHaveLength(1);
    const [tool] = request.tools;
    expect(tool.name).toBe(PARSE_TOOL_NAME);
    expect(tool.input_schema.required).toEqual(['people']);
    const person = tool.input_schema.properties.people.items;
    expect(person.required).toEqual(['layout', 'sourceLines', 'reviewConcerns', ...RAW_KEYS, ...KOREAN_KEYS, ...CLINIC_KEYS]);
    expect(person.properties.layout.enum).toEqual(['form', 'free']);
    expect(person.additionalProperties).toBe(false);
    expect(tool.input_schema.additionalProperties).toBe(false);
  });

  it('3. 첫 모델이 답하면 도구 입력을 반환한다', async () => {
    const send = vi.fn<SendMessage>().mockResolvedValue(good);
    const parser = createAnthropicParser({ send, model: 'first', fallbackModel: 'second' });
    await expect(parser.parse('hello', { signal: new AbortController().signal })).resolves.toBe(input);
    expect(send.mock.calls.map(([request]) => request.model)).toEqual(['first']);
  });

  it.each([
    { number: 4, title: '전송 오류', first: new Error('transport failed') },
    { number: 5, title: '글로만 답함', first: textOnly },
    { number: 6, title: '잘린 답', first: truncated },
  ])('$number. 첫 모델이 $title 상태면 대체 모델을 쓴다', async ({ first }) => {
    const send = vi.fn<SendMessage>().mockImplementationOnce(async () => {
      if (first instanceof Error) throw first;
      return first;
    }).mockResolvedValueOnce(good);
    const parser = createAnthropicParser({ send, model: 'first', fallbackModel: 'second' });
    const { signal } = new AbortController();
    await expect(parser.parse('hello', { signal })).resolves.toBe(input);
    expect(send.mock.calls.map(([request]) => request.model)).toEqual(['first', 'second']);
    expect(send.mock.calls[1][1].signal).toBe(signal);
  });

  it('7. 첫 모델의 시간 몫이 지나면 대체 모델을 쓴다', async () => {
    const send = vi.fn<SendMessage>().mockImplementationOnce((_request, { signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      }),
    ).mockResolvedValueOnce(good);

    const parser = createAnthropicParser({ send, model: 'first', fallbackModel: 'second', firstTimeoutMs: 20 });
    const { signal } = new AbortController();
    // AbortSignal.timeout의 타이머는 이벤트 루프를 붙들지 않는다.
    const keepAlive = setTimeout(() => {}, 1000);
    try {
      await expect(parser.parse('hello', { signal })).resolves.toBe(input);
    } finally {
      clearTimeout(keepAlive);
    }
    expect(send.mock.calls.map(([request]) => request.model)).toEqual(['first', 'second']);
    expect(send.mock.calls[0][1].signal.aborted).toBe(true);
    expect(send.mock.calls[1][1].signal).toBe(signal);
    expect(signal.aborted).toBe(false);
  });

  it('8. 두 답이 잘못됐거나 대체 모델이 없거나 전체 신호가 끊기면 끝낸다', async () => {
    const { signal } = new AbortController();
    const send = vi.fn<SendMessage>().mockResolvedValue(textOnly);

    const withFallback = createAnthropicParser({ send, model: 'first', fallbackModel: 'second' });
    await expect(withFallback.parse('', { signal })).rejects.toMatchObject({ code: 'AI_BAD_OUTPUT' });
    expect(send.mock.calls.map(([request]) => request.model)).toEqual(['first', 'second']);

    send.mockClear();
    const noFallback = createAnthropicParser({ send, model: 'first', fallbackModel: null });
    await expect(noFallback.parse('', { signal })).rejects.toMatchObject({ code: 'AI_BAD_OUTPUT' });
    expect(send.mock.calls.map(([request]) => request.model)).toEqual(['first']);
    expect(send.mock.calls[0][1].signal).toBe(signal);

    send.mockClear();
    const controller = new AbortController();
    controller.abort();
    await expect(withFallback.parse('', { signal: controller.signal })).rejects.toMatchObject({ code: 'AI_BAD_OUTPUT' });
    expect(send.mock.calls.map(([request]) => request.model)).toEqual(['first']);
    expect(send.mock.calls[0][1].signal.aborted).toBe(true);
  });
});
