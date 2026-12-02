import { describe, expect, it } from 'vitest';
import { emailLocaleOf } from './email-locale.js';

describe('emailLocaleOf', () => {
  it.each(['fr', 'fr-FR', 'fr-CA', 'FR', 'Fr-be', ' fr ', 'fr-Latn-BE', 'fr-419'])(
    'writes in French for the French tag "%s"',
    (language) => {
      expect(emailLocaleOf(language)).toBe('fr');
    },
  );

  it.each([
    'en',
    'en-GB',
    'de-DE',
    'es',
    'fra',
    'fr_FR',
    'frisian',
    '',
    'fr-',
    'fr--CA',
    'fr-CA-',
    'fr-toolongsubtag',
    'fr-C A',
  ])('writes in English, the default, for "%s"', (language) => {
    expect(emailLocaleOf(language)).toBe('en');
  });
});
