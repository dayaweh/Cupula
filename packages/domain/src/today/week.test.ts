import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import { isMonday, pendingWeek, weekNumber, weekRange, weekStartOf } from './week.ts';

describe('semana de segunda a domingo (2.6)', () => {
  it('na quarta-feira o início da semana é a segunda anterior', () => {
    expect(weekStartOf('2026-11-25')).toBe('2026-11-23');
  });

  it('na segunda-feira o início da semana é o próprio dia', () => {
    expect(weekStartOf('2026-11-30')).toBe('2026-11-30');
  });

  it('no domingo o início da semana é a segunda da mesma semana', () => {
    expect(weekStartOf('2026-11-29')).toBe('2026-11-23');
  });

  it('a virada de ano cai na mesma semana do calendário', () => {
    expect(weekStartOf('2027-01-01')).toBe('2026-12-28');
  });

  it('a semana vai da segunda ao domingo', () => {
    expect(weekRange('2026-11-23')).toEqual({ start: '2026-11-23', end: '2026-11-29' });
    expect(weekRange('2026-12-28')).toEqual({ start: '2026-12-28', end: '2027-01-03' });
  });

  it('weekRange recusa um dia que não é segunda', () => {
    expect(() => weekRange('2026-11-29')).toThrow(ValidationError);
  });

  it('isMonday separa segunda do resto', () => {
    expect(isMonday('2026-11-30')).toBe(true);
    expect(isMonday('2026-11-29')).toBe(false);
    expect(isMonday('2026-11-25')).toBe(false);
  });

  it('a pendência de domingo é a semana corrente', () => {
    expect(pendingWeek('2026-11-29')).toBe('2026-11-23');
  });

  it('de segunda a sábado a pendência é a semana anterior', () => {
    expect(pendingWeek('2026-11-30')).toBe('2026-11-23');
    expect(pendingWeek('2026-12-05')).toBe('2026-11-23');
  });

  it('weekNumber é o número ISO da semana', () => {
    expect(weekNumber('2026-11-23')).toBe(48);
    expect(weekNumber('2026-11-30')).toBe(49);
    expect(weekNumber('2026-01-01')).toBe(1);
  });

  it('weekNumber devolve 53 quando o ano ISO tem 53 semanas', () => {
    expect(weekNumber('2026-12-28')).toBe(53);
    expect(weekNumber('2027-01-01')).toBe(53);
  });

  it('weekNumber da virada de ano segue o ano ISO, não o ano civil', () => {
    expect(weekNumber('2025-12-29')).toBe(1);
    expect(weekNumber('2027-01-04')).toBe(1);
  });
});
