import { useT } from '@cupula/i18n/react';
import {
  CommandPalette,
  useDensity,
  useTheme,
  type CommandPaletteGroup,
  type ThemeChoice,
} from '@cupula/ui';
import { Monitor, Moon, Palette, Rows3, Rows4, Settings, Sun } from 'lucide-react';
import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { AREAS, SETTINGS_PATH, STYLEGUIDE_PATH } from '../areas.ts';

export interface CommandMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** A paleta do app: ir para qualquer área, trocar tema e densidade. */
export function CommandMenu({ open, onOpenChange }: CommandMenuProps) {
  const t = useT();
  const navigate = useNavigate();
  const { choice, setChoice } = useTheme();
  const { density, setDensity } = useDensity();

  const groups = useMemo<CommandPaletteGroup[]>(() => {
    const go = (path: string) => () => {
      void navigate(path);
    };
    const theme = (value: ThemeChoice) => ({
      ...(choice === value ? { hint: t('palette.commands.current') } : {}),
      onSelect: () => {
        setChoice(value);
      },
    });
    const compact = density === 'compact';

    return [
      {
        id: 'navigate',
        heading: t('palette.groups.navigate'),
        items: [
          ...AREAS.map((area) => {
            const Icon = area.icon;
            return {
              id: `go-${area.id}`,
              label: t(area.labelKey),
              icon: <Icon aria-hidden="true" />,
              onSelect: go(area.path),
            };
          }),
          {
            id: 'go-settings',
            label: t('nav.settings'),
            icon: <Settings aria-hidden="true" />,
            onSelect: go(SETTINGS_PATH),
          },
          {
            id: 'go-styleguide',
            label: t('nav.styleguide'),
            icon: <Palette aria-hidden="true" />,
            keywords: ['design', 'tokens', 'componentes'],
            onSelect: go(STYLEGUIDE_PATH),
          },
        ],
      },
      {
        id: 'appearance',
        heading: t('palette.groups.appearance'),
        items: [
          {
            id: 'theme-light',
            label: t('palette.commands.themeLight'),
            icon: <Sun aria-hidden="true" />,
            keywords: [t('theme.label')],
            ...theme('light'),
          },
          {
            id: 'theme-dark',
            label: t('palette.commands.themeDark'),
            icon: <Moon aria-hidden="true" />,
            keywords: [t('theme.label')],
            ...theme('dark'),
          },
          {
            id: 'theme-system',
            label: t('palette.commands.themeSystem'),
            icon: <Monitor aria-hidden="true" />,
            ...theme('system'),
          },
          {
            id: 'density-toggle',
            label: compact
              ? t('palette.commands.densityComfortable')
              : t('palette.commands.densityCompact'),
            icon: compact ? <Rows3 aria-hidden="true" /> : <Rows4 aria-hidden="true" />,
            keywords: [t('density.label')],
            onSelect: () => {
              setDensity(compact ? 'comfortable' : 'compact');
            },
          },
        ],
      },
    ];
  }, [t, navigate, choice, setChoice, density, setDensity]);

  return (
    <CommandPalette
      open={open}
      onOpenChange={onOpenChange}
      groups={groups}
      label={t('palette.label')}
      placeholder={t('palette.placeholder')}
      emptyText={t('palette.empty')}
      closeKeyLabel={t('common.escapeKey')}
    />
  );
}
