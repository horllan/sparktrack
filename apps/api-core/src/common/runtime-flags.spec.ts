import { describe, expect, it } from 'vitest';
import { shouldExposeApiDocs } from './runtime-flags';

describe('shouldExposeApiDocs', () => {
  it('hides Swagger in production by default', () => {
    expect(shouldExposeApiDocs({ NODE_ENV: 'production' })).toBe(false);
  });
  it('allows an explicit opt-in in production', () => {
    expect(shouldExposeApiDocs({ NODE_ENV: 'production', ENABLE_API_DOCS: 'true' })).toBe(true);
  });
  it('shows Swagger outside production', () => {
    expect(shouldExposeApiDocs({ NODE_ENV: 'development' })).toBe(true);
    expect(shouldExposeApiDocs({})).toBe(true);
  });
});
