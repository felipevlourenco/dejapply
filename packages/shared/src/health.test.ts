import { describe, expect, it } from 'vitest';
import { HealthResponse } from './health.js';

describe('HealthResponse', () => {
  it('accepts an ok status', () => {
    expect(HealthResponse.parse({ status: 'ok' })).toEqual({ status: 'ok' });
  });

  it.each([{ status: 'down' }, {}, null])('rejects %o', (value) => {
    expect(HealthResponse.safeParse(value).success).toBe(false);
  });
});
