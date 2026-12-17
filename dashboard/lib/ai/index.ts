import { loadAiConfig, type Env } from '../config';
import { createAnthropicParser } from './anthropic';
import { fakeFormParser } from './fake';
import { AiError, type FormParser } from './form-parser';

export function formParser(env?: Env): FormParser {
  const config = loadAiConfig(env);
  if (config.provider === 'fake') return fakeFormParser;
  return createAnthropicParser({
    model: config.model,
    fallbackModel: config.fallbackModel,
    async send(request, { signal }) {
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', cache: 'no-store', redirect: 'error', signal,
        headers: {
          'content-type': 'application/json',
          'anthropic-version': '2023-06-01',
          'x-api-key': config.apiKey,
        },
        body: JSON.stringify(request),
      });
      if (!response.ok) throw new AiError('AI_FAILED');
      const message = await response.json();
      if (!Array.isArray(message?.content)) throw new AiError('AI_BAD_OUTPUT');
      return message;
    },
  });
}
