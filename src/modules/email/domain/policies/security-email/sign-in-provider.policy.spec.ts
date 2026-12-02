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
    ['a GitHub username', '@cmartin'],
    ['a GitHub username with hyphens', '@camille-martin'],
    ['a GitHub username with more than four digits', '@camille2026'],
    ['a numeric GitHub username', '@12345678'],
    ['the longest GitHub username', `@${'c'.repeat(39)}`],
    ['a GitLab username with underscores', '@camille_martin'],
    ['a GitLab username with dots', '@camille.martin'],
    ['a GitLab username ending with an underscore', '@cmartin_'],
    ['a long GitLab username', `@${'c'.repeat(200)}`],
    ['a Google address', 'camille.martin@ateliernord.fr'],
    ['an address with a plus sign', 'camille.martin+cadenway@gmail.com'],
    ['a Microsoft address', 'c.martin@ateliernord.onmicrosoft.com'],
    ['an address with an apostrophe', "o'brien@example.com"],
    ['an address with a plus sign only', 'a+b@example.com'],
    ['an address with every dot-atom sign', "!#$%&'*+/=?^_`{|}~-@example.com"],
    ['an address with a local part of 64 characters', `${'c'.repeat(64)}@example.com`],
  ])('shows %s', (_kind, label) => {
    expect(shownProviderAccountLabel(label)).toBe(label);
  });

  it.each([
    ['a username that starts with a sign', '@-cmartin'],
    ['a username that ends with a dot', '@cmartin.'],
    ['a username with spaces', '@Appelez le 06'],
    ['a username with a slash', '@cmartin/evil'],
    ['a username with a bidirectional override', '@cmartin‮txt.exe'],
    ['a username with a zero-width space', '@c​martin'],
    ['a username with a line break', '@cmartin\nAppelez le support'],
    ['a username with a control character', '@cmartin\u0007'],
    ['a username with letters outside ASCII', '@сmartin'],
    ['a username longer than the contract allows', `@${'c'.repeat(254)}`],
    ['a bare at sign', '@'],
    ['a sentence', 'Appelez le support'],
    ['a link', 'https://evil.example'],
    ['a link behind an at sign', '@https://evil.example'],
    ['markup', '<b>cmartin</b>@ateliernord.fr'],
    ['a quoted local part', '"camille martin"@ateliernord.fr'],
    ['an address without a top-level domain', 'camille@localhost'],
    ['an address with a space', 'camille martin@ateliernord.fr'],
    ['an address with a bidirectional override', 'camille‮@ateliernord.fr'],
    ['an address with a zero-width space', 'camille​@ateliernord.fr'],
    ['an address with a control character', 'camille\u0000@ateliernord.fr'],
    ['an address with letters outside ASCII', 'сamille@ateliernord.fr'],
    ['an address with a script tag', '<script>alert(1)</script>@example.com'],
    ['an address with angle brackets', 'camille<b>@example.com'],
    ['an address whose local part starts with a dot', '.camille@example.com'],
    ['an address whose local part ends with a dot', 'camille.@example.com'],
    ['an address whose local part doubles a dot', 'camille..martin@example.com'],
    ['an address with a local part over 64 characters', `${'c'.repeat(65)}@example.com`],
    ['an address with two at signs', 'camille@martin@example.com'],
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
