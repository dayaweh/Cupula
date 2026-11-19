import type { SearchHit } from '@cupula/contracts';
import { zonedParts, type Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { CommandPalette, type CommandPaletteGroup, type ThemeChoice } from '@cupula/ui';
import {
  AlarmClock,
  CalendarDays,
  FileText,
  FolderKanban,
  History,
  Landmark,
  ListChecks,
  Lock,
  LogOut,
  Monitor,
  Moon,
  Palette,
  Plus,
  ReceiptText,
  Repeat,
  Rows3,
  Rows4,
  Settings,
  SquareCheck,
  Sun,
  Target,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useSearch } from '../api/hooks.ts';
import { ACTIVITY_PATH, AREAS, SETTINGS_PATH, STYLEGUIDE_PATH } from '../areas.ts';
import { useAppearance } from './appearance.ts';
import { useSessionActions } from './session-actions.ts';

const SEARCH_DEBOUNCE_MS = 250;

/** O valor só muda depois de `delay` ms sem digitação. */
function useDebounced(value: string, delay: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(value);
    }, delay);
    return () => {
      window.clearTimeout(timer);
    };
  }, [value, delay]);
  return debounced;
}

/** Hoje (`AAAA-MM-DD`) no fuso do app, no mesmo formato dos destinos da 2.14. */
function todayKeyNow(): string {
  const { year, month, day } = zonedParts(Date.now());
  const pad = (value: number, size = 2) => String(value).padStart(size, '0');
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

/**
 * Destino de um resultado da busca global; `null` quando o tipo ainda não tem tela.
 *
 * Os três tipos da fase 2 têm endereço próprio (contrato 2.14 e 5.7): a paleta não é dona
 * dessas telas, só entrega o id e o **dia da próxima ocorrência** no formato que cada uma
 * espera (`SearchHit.day`, calculado no servidor — QA-2-12 e QA-2-18).
 *
 * - o **evento** abre `/calendario?evento=<id>&data=<dia>`; sem dia no resultado (tipo
 *   antigo), a casca continua resolvendo a próxima ocorrência a partir de hoje (REV-2-15);
 * - a **rotina** leva `/calendario/rotinas?rotina=<id>&dia=<dia>`; sem dia, cai no dia de
 *   hoje, que é o comportamento anterior.
 */
function hitDestination(hit: SearchHit): string | null {
  const id = encodeURIComponent(hit.entityId);
  if (hit.entityType === 'page') return `/anotacoes/${id}`;
  if (hit.entityType === 'event') {
    return hit.day === null
      ? `/calendario?evento=${id}`
      : `/calendario?evento=${id}&data=${hit.day}`;
  }
  if (hit.entityType === 'task') return `/projetos/tarefas?tarefa=${id}`;
  if (hit.entityType === 'routine') {
    return `/calendario/rotinas?rotina=${id}&dia=${hit.day ?? todayKeyNow()}`;
  }
  // Lembrete mora no cartão da Início; o id abre a linha dele lá (o mesmo destino que o
  // servidor monta no feed e na notificação, 2.14/QA-2-08).
  if (hit.entityType === 'reminder') return `/?lembrete=${id}`;
  // Fase 4 (I6): hábito e meta têm tela própria na área `/metas` e abrem no detalhe pelo id.
  if (hit.entityType === 'habit') return `/metas/habitos/${id}`;
  if (hit.entityType === 'goal') return `/metas/metas/${id}`;
  // Fase 5 (I5): conta abre o detalhe; lançamento abre a lista com o item em foco; a
  // recorrência abre a tela de recorrências.
  if (hit.entityType === 'finance_account') return `/financas/contas/${id}`;
  if (hit.entityType === 'finance_transaction') return `/financas/lancamentos?lancamento=${id}`;
  if (hit.entityType === 'finance_recurrence') return '/financas/recorrencias';
  // Fase 6 (I8): o projeto abre o detalhe; a tarefa entra pela visão Tarefas (2.10).
  if (hit.entityType === 'project') return `/projetos/${id}`;
  // Arquivos (e qualquer tipo novo) não têm tela: melhor não navegar do que cair no Início.
  return null;
}

/** Ícone do resultado por tipo: cada área com o seu, como no feed (7.4). */
function hitIcon(hit: SearchHit) {
  if (hit.entityType === 'event') return <CalendarDays aria-hidden="true" />;
  if (hit.entityType === 'task') return <SquareCheck aria-hidden="true" />;
  if (hit.entityType === 'routine') return <ListChecks aria-hidden="true" />;
  if (hit.entityType === 'reminder') return <AlarmClock aria-hidden="true" />;
  if (hit.entityType === 'habit') return <Repeat aria-hidden="true" />;
  if (hit.entityType === 'goal') return <Target aria-hidden="true" />;
  if (hit.entityType === 'finance_account') return <Landmark aria-hidden="true" />;
  if (hit.entityType === 'finance_transaction') return <ReceiptText aria-hidden="true" />;
  if (hit.entityType === 'finance_recurrence') return <Repeat aria-hidden="true" />;
  if (hit.entityType === 'project') return <FolderKanban aria-hidden="true" />;
  return <FileText aria-hidden="true" />;
}

/** Rótulo do tipo, no mesmo vocabulário do feed e do painel da nota. */
function hitTypeLabel(hit: SearchHit, t: Translate): string {
  switch (hit.entityType) {
    case 'event':
      return t('calendar.views.kinds.event');
    case 'task':
      return t('calendar.views.kinds.task');
    case 'routine':
      return t('calendar.views.kinds.routine');
    case 'reminder':
      return t('palette.hitTypes.reminder');
    case 'habit':
      return t('palette.hitTypes.habit');
    case 'goal':
      return t('palette.hitTypes.goal');
    case 'finance_account':
      return t('palette.hitTypes.financeAccount');
    case 'finance_transaction':
      return t('palette.hitTypes.financeTransaction');
    case 'finance_recurrence':
      return t('palette.hitTypes.financeRecurrence');
    case 'project':
      return t('projetosInicio.paletteType');
    default:
      return t('palette.hitTypes.item');
  }
}

export interface CommandMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** A paleta do app: busca global, ir para qualquer área, tema, densidade e sessão. */
export function CommandMenu({ open, onOpenChange }: CommandMenuProps) {
  const t = useT();
  const navigate = useNavigate();
  const { theme: choice, density, changeTheme, changeDensity } = useAppearance();
  const { lockNow, signOut } = useSessionActions();
  const [query, setQuery] = useState('');
  const searchText = useDebounced(query, SEARCH_DEBOUNCE_MS).trim();
  const search = useSearch(open ? searchText : '');
  const hits = searchText.length > 0 && query.trim().length > 0 ? search.data?.items : undefined;

  const handleOpenChange = useCallback(
    (next: boolean) => {
      // A busca não fica guardada: a paleta sempre abre limpa.
      if (!next) setQuery('');
      onOpenChange(next);
    },
    [onOpenChange],
  );

  const groups = useMemo<CommandPaletteGroup[]>(() => {
    const go = (path: string) => () => {
      void navigate(path);
    };
    // Resultado de tipo sem tela não navega; não cai no Início por engano (QA-1-03).
    const hitAction = (hit: SearchHit): (() => void) => {
      const destination = hitDestination(hit);
      return destination === null ? () => undefined : go(destination);
    };
    const theme = (value: ThemeChoice) => ({
      ...(choice === value ? { hint: t('palette.commands.current') } : {}),
      onSelect: () => {
        changeTheme(value);
      },
    });
    const compact = density === 'compact';

    const searchGroup: CommandPaletteGroup[] =
      hits && hits.length > 0
        ? [
            {
              id: 'search',
              heading: t('palette.groups.search'),
              items: hits.map((hit) => ({
                id: `hit-${hit.entityType}-${hit.entityId}`,
                label: hit.title,
                icon: hitIcon(hit),
                hint: hitTypeLabel(hit, t),
                // O filtro da paleta compara com o texto digitado: o resultado veio do
                // servidor para esse texto, então ele entra como palavra-chave.
                keywords: [query, searchText, hit.snippet],
                onSelect: hitAction(hit),
              })),
            },
          ]
        : [];

    return [
      ...searchGroup,
      {
        id: 'navigate',
        heading: t('palette.groups.navigate'),
        items: [
          {
            id: 'new-finance-transaction',
            label: t('palette.commands.newTransaction'),
            icon: <Plus aria-hidden="true" />,
            keywords: [t('palette.keywords.newTransaction')],
            // Fase 5 (I5 e 7.2): a tela de lançamentos lê `novo` e abre o formulário rápido.
            onSelect: go('/financas/lancamentos?novo=1'),
          },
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
            id: 'go-activity',
            label: t('nav.activity'),
            icon: <History aria-hidden="true" />,
            keywords: [t('palette.keywords.activityLog'), t('palette.keywords.activityUndo')],
            onSelect: go(ACTIVITY_PATH),
          },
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
            keywords: [
              t('palette.keywords.design'),
              t('palette.keywords.tokens'),
              t('palette.keywords.components'),
            ],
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
              changeDensity(compact ? 'comfortable' : 'compact');
            },
          },
        ],
      },
      {
        id: 'session',
        heading: t('palette.groups.session'),
        items: [
          {
            id: 'session-lock',
            label: t('nav.lockNow'),
            icon: <Lock aria-hidden="true" />,
            keywords: [t('palette.keywords.lock'), t('palette.keywords.lockout')],
            onSelect: lockNow,
          },
          {
            id: 'session-sign-out',
            label: t('nav.signOut'),
            icon: <LogOut aria-hidden="true" />,
            keywords: [t('palette.keywords.signOut'), t('palette.keywords.logout')],
            onSelect: signOut,
          },
        ],
      },
    ];
  }, [
    t,
    navigate,
    choice,
    changeTheme,
    density,
    changeDensity,
    lockNow,
    signOut,
    hits,
    query,
    searchText,
  ]);

  return (
    <CommandPalette
      open={open}
      onOpenChange={handleOpenChange}
      groups={groups}
      label={t('palette.label')}
      placeholder={t('palette.placeholder')}
      emptyText={t('palette.empty')}
      closeKeyLabel={t('common.escapeKey')}
      query={query}
      onQueryChange={setQuery}
      busy={open && searchText.length > 0 && search.isFetching}
    />
  );
}
