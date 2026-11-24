import { expect, it } from 'vitest';
import { callError } from './call-record';
import { ModelCallError } from './types';

it('describes unclassified failures by built-in name and system code only', () => {
  const socket = new TypeError('private-error-sentinel', {
    cause: new Error('private', { cause: { code: 'UND_ERR_SOCKET' } }),
  });
  expect(callError(socket)).toMatchObject({
    code: 'provider_error',
    httpStatus: null,
    providerErrorType: 'TypeError.UND_ERR_SOCKET',
  });
  expect(callError({ status: 502, code: 'not-an-identifier' })).toMatchObject({
    httpStatus: 502,
    providerErrorType: 'object',
  });
  const known = new ModelCallError('truncated');
  expect(callError(known)).toBe(known);
  expect(callError(socket, AbortSignal.abort())).toMatchObject({ code: 'cancelled' });
});
