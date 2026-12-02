import { describe, expect, it } from 'vitest';
import type { InvitationEmailMessage } from '../../../application/models/invitation-email/invitation-email-message.model.js';
import {
  expiryDateLabel,
  firstNameOf,
  frenchDate,
  initialsOf,
  invitationEmailContext,
  memberCountLabel,
  ofOrganization,
  roleLabel,
} from './invitation-email-wording.js';

/**
 * Constant atelierNord
 *
 * @description
 * The invitation of the mockup: Hugo Durand invites to join Atelier Nord (18 members) as a member.
 *
 * @type {InvitationEmailMessage}
 */
const atelierNord: InvitationEmailMessage = {
  invitationId: '01938f71-5d0b-7c3e-9a51-2f0c4b8d7e10',
  inviterName: 'Hugo Durand',
  organizationName: 'Atelier Nord',
  memberCount: 18,
  role: 'member',
  expiresAt: new Date('2026-11-16T09:15:00.000Z'),
  language: 'fr',
};

describe('invitation e-mail wording', () => {
  it('names the proposed roles as the mockup does in French, and as the web application in English', () => {
    expect(roleLabel('admin', 'fr')).toBe('Administrateur');
    expect(roleLabel('member', 'fr')).toBe('Membre');
    expect(roleLabel('guest', 'fr')).toBe('Invité');
    expect(roleLabel('admin', 'en')).toBe('Administrator');
    expect(roleLabel('member', 'en')).toBe('Member');
    expect(roleLabel('guest', 'en')).toBe('Guest');
  });

  it('writes the expiry day in French, in Paris', () => {
    expect(frenchDate(new Date('2026-11-16T09:15:00.000Z'))).toBe('16 novembre 2026');
    // 23:30 in UTC is already the next day in Paris.
    expect(frenchDate(new Date('2026-11-16T23:30:00.000Z'))).toBe('17 novembre 2026');
    expect(frenchDate(new Date('2026-07-31T22:30:00.000Z'))).toBe('1er août 2026');
    expect(frenchDate(new Date('2027-01-11T12:00:00.000Z'))).toBe('11 janvier 2027');
  });

  it('writes the expiry day in English, in Paris', () => {
    expect(expiryDateLabel(new Date('2026-11-16T09:15:00.000Z'), 'en')).toBe('November 16, 2026');
    expect(expiryDateLabel(new Date('2026-11-16T23:30:00.000Z'), 'en')).toBe('November 17, 2026');
    expect(expiryDateLabel(new Date('2026-07-31T22:30:00.000Z'), 'fr')).toBe('1er août 2026');
  });

  it('takes the initials of the first two words, in capitals', () => {
    expect(initialsOf('Hugo Durand')).toBe('HD');
    expect(initialsOf('Atelier Nord')).toBe('AN');
    expect(initialsOf('Coopérative Lumen Sud')).toBe('CL');
    expect(initialsOf('lumen')).toBe('L');
    expect(initialsOf('élodie Ébrard')).toBe('ÉÉ');
    expect(initialsOf('')).toBe('');
  });

  it('calls the inviter by the first word of the name', () => {
    expect(firstNameOf('Hugo Durand')).toBe('Hugo');
    expect(firstNameOf('Jean-Pierre Martin')).toBe('Jean-Pierre');
    expect(firstNameOf('Inès')).toBe('Inès');
  });

  it('elides "de" before a vowel, and keeps it before a consonant or an h', () => {
    expect(ofOrganization('Atelier Nord')).toBe('d’Atelier Nord');
    expect(ofOrganization('Échelle')).toBe('d’Échelle');
    expect(ofOrganization('Studio Pivot')).toBe('de Studio Pivot');
    expect(ofOrganization('Hachette')).toBe('de Hachette');
  });

  it('counts the members in French, singular for one', () => {
    expect(memberCountLabel(1, 'fr')).toBe('1 membre');
    expect(memberCountLabel(18, 'fr')).toBe('18 membres');
    // French separates thousands with a narrow no-break space.
    expect(memberCountLabel(1200, 'fr')).toBe('1\u202f200 membres');
  });

  it('counts the members in English, singular for one', () => {
    expect(memberCountLabel(1, 'en')).toBe('1 member');
    expect(memberCountLabel(18, 'en')).toBe('18 members');
    expect(memberCountLabel(1200, 'en')).toBe('1,200 members');
  });

  it('links the button to the invitation in the web application', () => {
    expect(invitationEmailContext(atelierNord, 'fr', 'http://app.cadenway.localhost')).toEqual({
      inviterName: 'Hugo Durand',
      inviterFirstName: 'Hugo',
      inviterInitials: 'HD',
      organizationName: 'Atelier Nord',
      organizationInitials: 'AN',
      ofOrganization: 'd’Atelier Nord',
      memberCountLabel: '18 membres',
      roleLabel: 'Membre',
      expiryDate: '16 novembre 2026',
      invitationUrl: 'http://app.cadenway.localhost/invite/01938f71-5d0b-7c3e-9a51-2f0c4b8d7e10',
    });
  });

  it('words the values in English for an English e-mail', () => {
    expect(
      invitationEmailContext(
        { ...atelierNord, language: 'en' },
        'en',
        'http://app.cadenway.localhost',
      ),
    ).toEqual({
      inviterName: 'Hugo Durand',
      inviterFirstName: 'Hugo',
      inviterInitials: 'HD',
      organizationName: 'Atelier Nord',
      organizationInitials: 'AN',
      ofOrganization: 'Atelier Nord',
      memberCountLabel: '18 members',
      roleLabel: 'Member',
      expiryDate: 'November 16, 2026',
      invitationUrl: 'http://app.cadenway.localhost/invite/01938f71-5d0b-7c3e-9a51-2f0c4b8d7e10',
    });
  });
});
