import { describe, expect, it } from 'vitest';
import type { SecurityEmailClient } from '../../../application/models/security-email/security-email-client.model.js';
import {
  closedSessionsLabel,
  dateTimeLabel,
  dayLabel,
  dayMonthLabel,
  delayLabel,
  deviceLabel,
  generatedCodesLabel,
  shortDateTimeLabel,
  subjectDevice,
  unusedCodesLabel,
} from './security-email-wording.js';

/**
 * Constant firefoxOnWindows
 *
 * @description
 * The browser of Camille Martin in the mockup: Firefox on Windows, whose version the `User-Agent`
 * does not tell reliably.
 *
 * @type {SecurityEmailClient}
 */
const firefoxOnWindows: SecurityEmailClient = {
  deviceType: 'desktop',
  browser: 'Firefox',
  os: 'Windows',
  osVersion: null,
  ipAddress: '192.0.2.14',
};

describe('dateTimeLabel', () => {
  it('dates an instant in Paris as the mockup does: "9 novembre 2026 à 14:07 (heure de Paris)"', () => {
    expect(dateTimeLabel(new Date('2026-11-09T13:07:00.000Z'), 'Europe/Paris', 'fr')).toBe(
      '9 novembre 2026 à 14:07 (heure de Paris)',
    );
  });

  it('dates an instant in English on 12 hours: "November 9, 2026 at 2:07 PM (Paris time)"', () => {
    expect(dateTimeLabel(new Date('2026-11-09T13:07:00.000Z'), 'Europe/Paris', 'en')).toBe(
      'November 9, 2026 at 2:07 PM (Paris time)',
    );
    expect(dateTimeLabel(new Date('2026-11-09T13:07:00.000Z'), 'America/New_York', 'en')).toBe(
      'November 9, 2026 at 8:07 AM (UTC−5)',
    );
    expect(dateTimeLabel(new Date('2026-11-30T23:00:00.000Z'), 'Europe/Paris', 'en')).toBe(
      'December 1, 2026 at 12:00 AM (Paris time)',
    );
  });

  it('follows summer time in Paris', () => {
    expect(dateTimeLabel(new Date('2026-07-14T08:05:00.000Z'), 'Europe/Paris', 'fr')).toBe(
      '14 juillet 2026 à 10:05 (heure de Paris)',
    );
  });

  it('dates an instant in the time zone of the account, named by its offset', () => {
    expect(dateTimeLabel(new Date('2026-11-09T13:07:00.000Z'), 'America/New_York', 'fr')).toBe(
      '9 novembre 2026 à 08:07 (UTC−5)',
    );
    expect(dateTimeLabel(new Date('2026-11-09T13:07:00.000Z'), 'UTC', 'fr')).toBe(
      '9 novembre 2026 à 13:07 (UTC)',
    );
  });

  it('reads a time zone the runtime does not know as Paris', () => {
    expect(dateTimeLabel(new Date('2026-11-09T13:07:00.000Z'), 'Mars/Olympus_Mons', 'fr')).toBe(
      '9 novembre 2026 à 14:07 (heure de Paris)',
    );
    expect(dateTimeLabel(new Date('2026-11-09T13:07:00.000Z'), 'Mars/Olympus_Mons', 'en')).toBe(
      'November 9, 2026 at 2:07 PM (Paris time)',
    );
  });

  it('writes the first of the month as "1er" and midnight on 24 hours', () => {
    expect(dateTimeLabel(new Date('2026-11-30T23:00:00.000Z'), 'Europe/Paris', 'fr')).toBe(
      '1er décembre 2026 à 00:00 (heure de Paris)',
    );
  });
});

describe('shortDateTimeLabel, dayLabel and dayMonthLabel', () => {
  it('drop the year or the time as the preheaders and headings of the mockup do', () => {
    const instant: Date = new Date('2026-11-09T07:42:00.000Z');
    const deletion: Date = new Date('2026-12-09T15:30:00.000Z');

    expect(shortDateTimeLabel(instant, 'Europe/Paris', 'fr')).toBe('9 novembre à 08:42');
    expect(dayLabel(deletion, 'Europe/Paris', 'fr')).toBe('9 décembre 2026');
    expect(dayMonthLabel(deletion, 'Europe/Paris', 'fr')).toBe('9 décembre');
    expect(shortDateTimeLabel(instant, 'Europe/Paris', 'en')).toBe('November 9 at 8:42 AM');
    expect(dayLabel(deletion, 'Europe/Paris', 'en')).toBe('December 9, 2026');
    expect(dayMonthLabel(deletion, 'Europe/Paris', 'en')).toBe('December 9');
  });

  it('take the day in the time zone of the account', () => {
    const instant: Date = new Date('2026-12-09T23:30:00.000Z');

    expect(dayLabel(instant, 'Europe/Paris', 'fr')).toBe('10 décembre 2026');
    expect(dayLabel(instant, 'America/New_York', 'fr')).toBe('9 décembre 2026');
    expect(dayLabel(instant, 'America/New_York', 'en')).toBe('December 9, 2026');
  });
});

describe('delayLabel', () => {
  it('counts the days until the deletion: "30 jours", "1 jour", "30 days", "1 day"', () => {
    const from: Date = new Date('2026-11-09T15:30:00.000Z');

    expect(delayLabel(from, new Date('2026-12-09T15:30:00.000Z'), 'fr')).toBe('30 jours');
    expect(delayLabel(from, new Date('2026-11-10T15:30:00.000Z'), 'fr')).toBe('1 jour');
    expect(delayLabel(from, new Date('2026-11-09T16:30:00.000Z'), 'fr')).toBe('1 jour');
    expect(delayLabel(from, new Date('2026-12-09T15:30:00.000Z'), 'en')).toBe('30 days');
    expect(delayLabel(from, new Date('2026-11-09T16:30:00.000Z'), 'en')).toBe('1 day');
  });
});

describe('deviceLabel', () => {
  it('names the browser on the operating system, with its version when known', () => {
    expect(deviceLabel(firefoxOnWindows, 'fr')).toBe('Firefox sur Windows');
    expect(
      deviceLabel({ ...firefoxOnWindows, browser: 'Safari', os: 'iOS', osVersion: '18.1' }, 'fr'),
    ).toBe('Safari sur iOS 18.1');
    expect(deviceLabel(firefoxOnWindows, 'en')).toBe('Firefox on Windows');
  });

  it.each<[Partial<SecurityEmailClient>, string]>([
    [{ os: null }, 'Firefox sur un ordinateur'],
    [{ os: null, deviceType: 'mobile' }, 'Firefox sur un mobile'],
    [{ os: null, deviceType: 'tablet' }, 'Firefox sur une tablette'],
    [{ os: null, deviceType: 'unknown' }, 'Firefox'],
    [{ browser: null }, 'Navigateur inconnu sur Windows'],
    [{ browser: null, osVersion: '11' }, 'Navigateur inconnu sur Windows 11'],
    [{ browser: null, os: null }, 'Ordinateur'],
    [{ browser: null, os: null, deviceType: 'mobile' }, 'Mobile'],
    [{ browser: null, os: null, deviceType: 'unknown' }, 'Appareil inconnu'],
    [{ browser: null, os: null, deviceType: 'watch' }, 'Appareil inconnu'],
    [{ browser: null, os: null, deviceType: 'constructor' }, 'Appareil inconnu'],
    [{ os: null, deviceType: 'toString' }, 'Firefox'],
  ])(
    'says what is known in French when a part is unreadable: %j gives "%s"',
    (overrides, label) => {
      expect(deviceLabel({ ...firefoxOnWindows, ...overrides }, 'fr')).toBe(label);
    },
  );

  it.each<[Partial<SecurityEmailClient>, string]>([
    [{ os: null }, 'Firefox on a computer'],
    [{ os: null, deviceType: 'mobile' }, 'Firefox on a phone'],
    [{ os: null, deviceType: 'tablet' }, 'Firefox on a tablet'],
    [{ browser: null, osVersion: '11' }, 'Unknown browser on Windows 11'],
    [{ browser: null, os: null, deviceType: 'tablet' }, 'Tablet'],
    [{ browser: null, os: null, deviceType: 'constructor' }, 'Unknown device'],
  ])(
    'says what is known in English when a part is unreadable: %j gives "%s"',
    (overrides, label) => {
      expect(deviceLabel({ ...firefoxOnWindows, ...overrides }, 'en')).toBe(label);
    },
  );
});

describe('subjectDevice', () => {
  it('names the browser and the operating system without versions', () => {
    const safari: SecurityEmailClient = {
      ...firefoxOnWindows,
      browser: 'Safari',
      os: 'iOS',
      osVersion: '18.1',
    };

    expect(subjectDevice(safari, 'fr')).toBe('Safari sur iOS');
    expect(subjectDevice(safari, 'en')).toBe('Safari on iOS');
  });

  it('is empty when the browser or the operating system is unknown, so the subject falls back', () => {
    expect(subjectDevice({ ...firefoxOnWindows, browser: null }, 'fr')).toBe('');
    expect(subjectDevice({ ...firefoxOnWindows, os: null }, 'en')).toBe('');
  });
});

describe('closedSessionsLabel', () => {
  it('says the sessions a reset closed, never a fixed number', () => {
    expect(closedSessionsLabel('reset', 3, 'fr')).toBe('vos 3 autres sessions ont été fermées');
    expect(closedSessionsLabel('reset', 5, 'fr')).toBe('vos 5 autres sessions ont été fermées');
    expect(closedSessionsLabel('reset', 1, 'fr')).toBe('votre autre session a été fermée');
    expect(closedSessionsLabel('reset', 3, 'en')).toBe('your 3 other sessions were closed');
    expect(closedSessionsLabel('reset', 1, 'en')).toBe('your other session was closed');
  });

  it('closes nothing for a change from a session, nor for a reset that kept the other sessions', () => {
    expect(closedSessionsLabel('change', 0, 'fr')).toBe('');
    expect(closedSessionsLabel('reset', 0, 'fr')).toBe('');
    expect(closedSessionsLabel('change', 2, 'en')).toBe('');
  });
});

describe('generatedCodesLabel and unusedCodesLabel', () => {
  it('count the backup codes as the mockup does: "10 codes générés", "7 codes inutilisés sur 10"', () => {
    expect(generatedCodesLabel(10, 'fr')).toBe('10 codes générés');
    expect(unusedCodesLabel(10, 'fr')).toBe('10 codes inutilisés sur 10');
    expect(unusedCodesLabel(7, 'fr')).toBe('7 codes inutilisés sur 10');
  });

  it('count fewer than two codes in the singular, as French does', () => {
    expect(generatedCodesLabel(1, 'fr')).toBe('1 code généré');
    expect(unusedCodesLabel(1, 'fr')).toBe('1 code inutilisé sur 10');
    expect(unusedCodesLabel(0, 'fr')).toBe('0 code inutilisé sur 10');
  });

  it('count the backup codes in English as the web application does: "7 unused codes out of 10"', () => {
    expect(generatedCodesLabel(10, 'en')).toBe('10 codes generated');
    expect(generatedCodesLabel(1, 'en')).toBe('1 code generated');
    expect(unusedCodesLabel(7, 'en')).toBe('7 unused codes out of 10');
    expect(unusedCodesLabel(1, 'en')).toBe('1 unused code out of 10');
    expect(unusedCodesLabel(0, 'en')).toBe('0 unused codes out of 10');
  });
});
