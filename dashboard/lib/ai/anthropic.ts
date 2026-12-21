import { AiError, type FormParser } from './form-parser';
import { buildParseRequest, PARSE_TOOL_NAME, type ParseRequest } from './prompt';

export interface AiMessage {
  stop_reason: string | null;
  content: { type: string; name?: string; input?: unknown }[];
}

export type SendMessage = (request: ParseRequest, opts: { signal: AbortSignal }) => Promise<AiMessage>;

export function createAnthropicParser({
  send,
  model,
  fallbackModel,
  firstTimeoutMs = 30_000,
}: {
  send: SendMessage;
  model: string;
  fallbackModel: string | null;
  firstTimeoutMs?: number;
}): FormParser {
  async function parseWithModel(modelName: string, text: string, signal: AbortSignal): Promise<unknown> {
    const message = await send(buildParseRequest(modelName, text), { signal });
    if (message.stop_reason === 'max_tokens') throw new AiError('AI_BAD_OUTPUT');
    const tool = message.content.find((block) => block.type === 'tool_use');
    if (!tool || tool.name !== PARSE_TOOL_NAME || !tool.input) throw new AiError('AI_BAD_OUTPUT');
    const data = tool.input;
    if (typeof data !== 'object' || !('people' in data) || !Array.isArray(data.people) ||
        !data.people.length || !data.people.every(person => person && ['form', 'free'].includes(person.layout))) {
      throw new AiError('AI_BAD_OUTPUT');
    }
    return data;
  }

  return {
    async parse(text, { signal }) {
      if (fallbackModel === null) return parseWithModel(model, text, signal);

      try {
        const firstSignal = AbortSignal.any([signal, AbortSignal.timeout(firstTimeoutMs)]);
        return await parseWithModel(model, text, firstSignal);
      } catch (error) {
        if (signal.aborted) throw error;
        return parseWithModel(fallbackModel, text, signal);
      }
    },
  };
}
