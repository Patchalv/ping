import { describe, expect, it } from 'vitest';
import { adminRequesterOf } from './email-change';

const tokenWith = (claims: unknown) =>
  `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;

describe('adminRequesterOf (who asked for an email-change link, #147)', () => {
  it('reads the Admin from a link an Admin asked for', () => {
    expect(adminRequesterOf(tokenWith({ userId: 's1', requestedBy: 'a1' }))).toBe('a1');
  });

  it.each([
    ['a link the Staff member asked for', tokenWith({ userId: 's1' })],
    ['a requestedBy that isn’t a string', tokenWith({ requestedBy: 42 })],
    ['claims that aren’t an object', tokenWith('a1')],
    ['a payload that isn’t JSON', 'eyJ.bm90IGpzb24.sig'],
    ['no payload', 'not-a-token'],
  ])('answers nobody for %s', (_name, token) => {
    expect(adminRequesterOf(token)).toBeUndefined();
  });
});
