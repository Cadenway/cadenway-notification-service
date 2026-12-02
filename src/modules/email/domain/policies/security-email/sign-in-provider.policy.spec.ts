import { describe, expect, it } from 'vitest';
import { knownSignInProvider, shownProviderAccountLabel } from './sign-in-provider.policy.js';

describe('knownSignInProvider', () => {
  it.each(['google', 'github', 'microsoft', 'gitlab'])(
    'names a provider the contract lists today: %s',
    (provider) => {
      expect(knownSignInProvider(provider)).toBe(provider);
    },
  );

  it.each(['apple', 'GitHub', 'github ', '', 'toString', '__proto__'])(
    'names a provider this version does not know generically: %j',
    (provider) => {
      expect(knownSignInProvider(provider)).toBeNull();
    },
  );
});

describe('shownProviderAccountLabel', () => {
  it.each([
    '@cmartin',
    '@camille-martin',
    '@camille_martin',
    '@cmartin2026',
    'camille.martin@ateliernord.fr',
    'camille.martin+cadenway@gmail.com',
    'c.martin@ateliernord.onmicrosoft.com',
  ])('shows a username or an address of a provider account: %j', (label) => {
    expect(shownProviderAccountLabel(label)).toBe(label);
  });

  it.each([
    ['a username that looks like a domain', '@cadenway.support'],
    ['a username with a phone number', '@0612345678'],
    ['a username that starts with a sign', '@-cmartin'],
    ['a username with spaces', '@Appelez le 06'],
    ['a username longer than GitLab allows', `@${'c'.repeat(65)}`],
    ['a bare at sign', '@'],
    ['a sentence', 'Appelez le support'],
    ['a link', 'https://evil.example'],
    ['markup', '<b>cmartin</b>@ateliernord.fr'],
    ['a quoted local part', '"camille martin"@ateliernord.fr'],
    ['an address without a top-level domain', 'camille@localhost'],
    ['an address with a space', 'camille martin@ateliernord.fr'],
    [
      'an address longer than the contract allows',
      `c@${['a', 'b', 'c', 'd'].map((letter) => letter.repeat(63)).join('.')}.fr`,
    ],
    ['an empty label', ''],
  ])('names no account for %s', (_kind, label) => {
    expect(shownProviderAccountLabel(label)).toBeNull();
  });

  it('names no account when the event gives none', () => {
    expect(shownProviderAccountLabel(null)).toBeNull();
  });
});
