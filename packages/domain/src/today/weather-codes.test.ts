import { describe, expect, it } from 'vitest';
import { WEATHER_CONDITIONS } from '@cupula/contracts';
import { weatherConditionFromCode } from './weather-codes.ts';

describe('códigos WMO para as 9 condições (2.13)', () => {
  it('0 é céu limpo', () => {
    expect(weatherConditionFromCode(0)).toBe('clear');
  });

  it('1 e 2 são parcialmente nublados', () => {
    expect(weatherConditionFromCode(1)).toBe('partly_cloudy');
    expect(weatherConditionFromCode(2)).toBe('partly_cloudy');
  });

  it('3 é nublado', () => {
    expect(weatherConditionFromCode(3)).toBe('cloudy');
  });

  it('45 e 48 são neblina', () => {
    expect(weatherConditionFromCode(45)).toBe('fog');
    expect(weatherConditionFromCode(48)).toBe('fog');
  });

  it('51 a 57 são garoa, inclusive a garoa congelante', () => {
    for (const code of [51, 53, 55, 56, 57]) {
      expect(weatherConditionFromCode(code)).toBe('drizzle');
    }
  });

  it('61 a 67 são chuva, inclusive a chuva congelante', () => {
    for (const code of [61, 63, 65, 66, 67]) {
      expect(weatherConditionFromCode(code)).toBe('rain');
    }
  });

  it('71 a 77 são neve', () => {
    for (const code of [71, 73, 75, 77]) {
      expect(weatherConditionFromCode(code)).toBe('snow');
    }
  });

  it('80 a 82 são pancadas de chuva', () => {
    for (const code of [80, 81, 82]) {
      expect(weatherConditionFromCode(code)).toBe('showers');
    }
  });

  it('85 e 86 são pancadas de neve', () => {
    expect(weatherConditionFromCode(85)).toBe('snow');
    expect(weatherConditionFromCode(86)).toBe('snow');
  });

  it('95 a 99 são tempestade', () => {
    for (const code of [95, 96, 99]) {
      expect(weatherConditionFromCode(code)).toBe('thunderstorm');
    }
  });

  it('código desconhecido cai em nublado e nunca sai das 9 condições', () => {
    for (const code of [-1, 4, 20, 44, 58, 68, 78, 83, 87, 94, 100, 802]) {
      expect(weatherConditionFromCode(code)).toBe('cloudy');
    }
    expect(WEATHER_CONDITIONS).toContain(weatherConditionFromCode(999));
  });
});
