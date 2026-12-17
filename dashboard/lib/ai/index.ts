import { loadAiConfig, type Env } from '../config';
import { fakeFormParser } from './fake';
import { AiError, type FormParser } from './form-parser';

export function formParser(env?: Env): FormParser {
  if (loadAiConfig(env).provider === 'fake') return fakeFormParser;
  throw new AiError('AI_NOT_CONFIGURED');
}
