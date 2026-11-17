// Design system da Cúpula. Os estilos entram por `@cupula/ui/styles.css`.
// Nenhum componente carrega texto próprio: rótulos chegam por props (i18n é de quem usa).

export { cn } from './lib/cn.ts';
export { readStored, writeStored } from './lib/storage.ts';
export { useStoredState } from './lib/use-stored-state.ts';

export {
  THEME_CHOICES,
  THEME_STORAGE_KEY,
  ThemeProvider,
  useTheme,
  type ResolvedTheme,
  type ThemeChoice,
} from './theme/theme-provider.tsx';
export { ThemeToggle, type ThemeToggleProps } from './theme/theme-toggle.tsx';
export {
  DENSITIES,
  DENSITY_STORAGE_KEY,
  DensityProvider,
  useDensity,
  type Density,
} from './theme/density-provider.tsx';

export * from './components/button.tsx';
export * from './components/charts/bar-chart.tsx';
export * from './components/charts/chart-support.tsx';
export * from './components/charts/heatmap.tsx';
export * from './components/charts/line-chart.tsx';
export * from './components/charts/radar-chart.tsx';
export * from './components/choice.tsx';
export * from './components/command-palette.tsx';
export * from './components/display.tsx';
export * from './components/feedback.tsx';
export * from './components/field.tsx';
export * from './components/input.tsx';
export * from './components/overlays.tsx';
export * from './components/page.tsx';
export * from './components/progress.tsx';
export * from './components/states.tsx';
export * from './components/tabs.tsx';
export * from './components/toast.tsx';
export * from './illustrations/illustrations.tsx';
