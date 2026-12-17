import { describe, expect, it } from 'vitest';
import { ConfigError, loadAiConfig } from '../config';
import { fakeFormParser } from './fake';
import { AiError } from './form-parser';
import { formParser } from './index';

const anthropic = {
  AI_PROVIDER: 'anthropic',
  ANTHROPIC_API_KEY: 'test-key',
  AI_MODEL: 'test-model',
};

describe('폼 읽기 설정과 파서 선택', () => {
  it('1. 개발에서만 가짜 파서를 허용하고 빈 값과 모르는 제공자를 거절한다', () => {
    expect(loadAiConfig({ AI_PROVIDER: 'fake' })).toEqual({ provider: 'fake' });
    expect(() => loadAiConfig({ AI_PROVIDER: 'fake', NODE_ENV: 'production' })).toThrow(
      new ConfigError('AI_PROVIDER: 운영에서는 anthropic 이어야 합니다.'),
    );
    for (const provider of ['', 'openai']) {
      expect(() => loadAiConfig({ AI_PROVIDER: provider })).toThrow(ConfigError);
      expect(() => loadAiConfig({ AI_PROVIDER: provider })).toThrow('AI_PROVIDER: fake 또는 anthropic 이어야 합니다.');
    }
  });

  it('2. 기본 모델과 키가 필요하고 대체 모델은 생략할 수 있다', () => {
    expect(loadAiConfig({ ...anthropic, NODE_ENV: 'production', AI_FALLBACK_MODEL: 'test-fallback' })).toEqual({
      provider: 'anthropic',
      apiKey: 'test-key',
      model: 'test-model',
      fallbackModel: 'test-fallback',
    });
    expect(loadAiConfig(anthropic)).toEqual({
      provider: 'anthropic',
      apiKey: 'test-key',
      model: 'test-model',
      fallbackModel: null,
    });
    expect(() => loadAiConfig({ ...anthropic, AI_MODEL: ' ' })).toThrow('AI_MODEL: 값이 필요합니다.');
    expect(() => loadAiConfig({ ...anthropic, ANTHROPIC_API_KEY: undefined })).toThrow('ANTHROPIC_API_KEY: 값이 필요합니다.');
  });

  it('3. 가짜 파서를 고르고 설정이 없거나 실제 연동 전이면 오류를 돌려준다', () => {
    expect(formParser({ AI_PROVIDER: 'fake' })).toBe(fakeFormParser);
    expect(() => formParser({})).toThrow(ConfigError);
    expect(() => formParser(anthropic)).toThrow(AiError);
    expect(() => formParser(anthropic)).toThrow('AI_NOT_CONFIGURED');
  });
});
