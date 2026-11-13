import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { DEFAULT_LOCALE, createTranslator, t, type Locale, type Translate } from './translate.ts';

interface I18nContextValue {
  locale: Locale;
  t: Translate;
}

// Sem provider vale o idioma padrão: componente isolado (teste, styleguide) não quebra.
const I18nContext = createContext<I18nContextValue>({ locale: DEFAULT_LOCALE, t });

export function I18nProvider({
  locale = DEFAULT_LOCALE,
  children,
}: {
  locale?: Locale;
  children: ReactNode;
}) {
  const value = useMemo(() => ({ locale, t: createTranslator(locale) }), [locale]);
  return <I18nContext value={value}>{children}</I18nContext>;
}

/** Função de tradução do idioma atual. */
export function useT(): Translate {
  return useContext(I18nContext).t;
}

export function useLocale(): Locale {
  return useContext(I18nContext).locale;
}
