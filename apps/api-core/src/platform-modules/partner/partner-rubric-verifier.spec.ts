import { describe, expect, it } from 'vitest';
import { SubmitPartnerRubricSchema } from './partner.module';

const base = {
  externalLearnerId: 'reg-123',
  externalEvaluationId: 'rub_1',
  qualityScore: 0.8,
  observedSignals: [{ signal: 'persistence', intensity: 3 }],
};

describe('partner rubric verifierKind', () => {
  it('defaults to HUMAN for existing partners (backwards compatible)', () => {
    expect(SubmitPartnerRubricSchema.parse(base).verifierKind).toBe('HUMAN');
  });
  it('accepts AI_AGENT and AUTOMATED', () => {
    expect(SubmitPartnerRubricSchema.parse({ ...base, verifierKind: 'AI_AGENT' }).verifierKind).toBe('AI_AGENT');
    expect(SubmitPartnerRubricSchema.parse({ ...base, verifierKind: 'AUTOMATED' }).verifierKind).toBe('AUTOMATED');
  });
  it('rejects unknown verifier kinds', () => {
    expect(() => SubmitPartnerRubricSchema.parse({ ...base, verifierKind: 'ROBOT' })).toThrow();
  });
});
