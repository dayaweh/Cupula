import type { SearchHit } from '@cupula/contracts';
import { zonedParts, type Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { CommandPalette, type CommandPaletteGroup, type ThemeChoice } from '@cupula/ui';
import {
  AlarmClock,
  BookHeart,
  Bot,
  Cake,
  CalendarCheck,
  CalendarDays,
  FileText,
  FolderKanban,
  History,
  Landmark,
  ListChecks,
  Lock,
  LogOut,
  MapPin,
  Monitor,
  Moon,
  Palette,
  Plane,
  Plus,
  ReceiptText,
  Repeat,
  Rows3,
  Rows4,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  SquareCheck,
  Sun,
  Target,
  Ticket,
  UserPlus,
  UsersRound,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useCircles } from '../api/circles-hooks.ts';
import { usePendingReview } from '../api/reviews-hooks.ts';
import { useSaveSearchRecent, useSearchRecents } from '../api/search-hooks.ts';
import { useSearch } from '../api/hooks.ts';
import { ACTIVITY_PATH, AREAS, SETTINGS_PATH, STYLEGUIDE_PATH } from '../areas.ts';
import { PersonAvatar } from '../pages/people/person-avatar.tsx';
import { QuickCreatePerson } from '../pages/people/quick-create.tsx';
import { useAppearance } from './appearance.ts';
import { useSessionActions } from './session-actions.ts';

const SEARCH_DEBOUNCE_MS = 250;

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

function todayKeyNow(): string {
  const { year, month, day } = zonedParts(Date.now());
  const pad = (value: number, size = 2) => String(value).padStart(size, '0');
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

function weekStartNow(): string {
  const { year, month, day } = zonedParts(Date.now());
  const instant = Date.UTC(year, month - 1, day);
  const weekday = (new Date(instant).getUTCDay() + 6) % 7;
  return new Date(instant - weekday * 86_400_000).toISOString().slice(0, 10);
}

function currentYearNow(): number {
  return zonedParts(Date.now()).year;
}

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
  if (hit.entityType === 'reminder') return `/?lembrete=${id}`;
  if (hit.entityType === 'habit') return `/metas/habitos/${id}`;
  if (hit.entityType === 'goal') return `/metas/metas/${id}`;
  if (hit.entityType === 'finance_account') return `/financas/contas/${id}`;
  if (hit.entityType === 'finance_transaction') return `/financas/lancamentos?lancamento=${id}`;
  if (hit.entityType === 'finance_recurrence') return '/financas/recorrencias';
  if (hit.entityType === 'project') return `/projetos/${id}`;
  if (hit.entityType === 'person') return `/pessoas/${id}`;
  if (hit.entityType === 'travel_trip') return `/viagens/${id}`;
  if (hit.entityType === 'travel_reservation') {
    const tripId = hit.tripId;
    if (typeof tripId !== 'string' || tripId.length === 0) return '/viagens';
    return `/viagens/${encodeURIComponent(tripId)}?aba=reservas&reserva=${id}`;
  }
  if (hit.entityType === 'travel_place') return `/viagens/quero-conhecer?lugar=${id}`;
  if (hit.entityType === 'dream') return `/sonhos/sonho/${id}`;
  if (hit.entityType === 'dream_board') return `/sonhos/quadros/${id}`;
  return null;
}

function hitIcon(hit: SearchHit) {
  if (hit.special === 'journal') return <BookHeart aria-hidden="true" />;
  if (hit.special === 'review') return <CalendarCheck aria-hidden="true" />;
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
  if (hit.entityType === 'person') {
    return (
      <span aria-hidden="true">
        <PersonAvatar name={hit.title} photoFileId={null} size="sm" />
      </span>
    );
  }
  if (hit.entityType === 'travel_trip') return <Plane aria-hidden="true" />;
  if (hit.entityType === 'travel_reservation') return <Ticket aria-hidden="true" />;
  if (hit.entityType === 'travel_place') return <MapPin aria-hidden="true" />;
  if (hit.entityType === 'dream' || hit.entityType === 'dream_board') {
    return <Sparkles aria-hidden="true" />;
  }
  return <FileText aria-hidden="true" />;
}

function hitTypeLabel(hit: SearchHit, t: Translate): string {
  if (hit.special === 'journal') return t('command.special.journal');
  if (hit.special === 'review') return t('command.special.review');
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
    case 'person':
      return t('people.inicio.paletteType');
    case 'travel_trip':
      return t('travel.activity.trip');
    case 'travel_reservation':
      return t('travel.activity.reservation');
    case 'travel_place':
      return t('travel.activity.place');
    case 'dream':
      return t('palette.hitTypes.dream');
    case 'dream_board':
      return t('palette.hitTypes.dreamBoard');
    default:
      return t('palette.hitTypes.item');
  }
}

export interface CommandMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CommandMenu({ open, onOpenChange }: CommandMenuProps) {
  const t = useT();
  const navigate = useNavigate();
  const { theme: choice, density, changeTheme, changeDensity } = useAppearance();
  const { lockNow, signOut } = useSessionActions();
  const [query, setQuery] = useState('');
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const circles = useCircles();
  const pending = usePendingReview(open);
  const recents = useSearchRecents(open);
  const saveRecent = useSaveSearchRecent();
  const searchText = useDebounced(query, SEARCH_DEBOUNCE_MS).trim();
  const search = useSearch(open ? searchText : '');
  const hits = searchText.length > 0 && query.trim().length > 0 ? search.data?.items : undefined;

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (!next) setQuery('');
      onOpenChange(next);
    },
    [onOpenChange],
  );

  const groups = useMemo<CommandPaletteGroup[]>(() => {
    const go = (path: string) => () => {
      void navigate(path);
    };
    const hitAction = (hit: SearchHit): (() => void) => {
      const destination = hitDestination(hit);
      return destination === null
        ? () => undefined
        : () => {
            if (searchText !== '') saveRecent.mutate({ query: searchText });
            go(destination)();
          };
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
                keywords: [query, searchText, hit.snippet],
                onSelect: hitAction(hit),
              })),
            },
          ]
        : [];

    const recentGroup: CommandPaletteGroup[] =
      searchText === '' && (recents.data?.items.length ?? 0) > 0
        ? [
            {
              id: 'recents',
              heading: t('command.recents'),
              items: (recents.data?.items ?? []).map((recent) => ({
                id: `recent-${recent.id}`,
                label: recent.query,
                icon: <History aria-hidden="true" />,
                onSelect: go(`/busca?q=${encodeURIComponent(recent.query)}`),
              })),
            },
          ]
        : [];

    const searchAllGroup: CommandPaletteGroup[] =
      searchText !== ''
        ? [
            {
              id: 'search-all',
              heading: t('command.searchAllGroup'),
              pinLast: true,
              items: [
                {
                  id: 'search-all',
                  label: t('command.searchAll'),
                  icon: <Search aria-hidden="true" />,
                  onSelect: go(`/busca?q=${encodeURIComponent(searchText)}`),
                },
              ],
            },
          ]
        : [];

    return [
      ...recentGroup,
      ...searchGroup,
      {
        id: 'navigate',
        heading: t('palette.groups.navigate'),
        items: [
          {
            id: 'go-journal-today',
            label: t('command.diaryToday'),
            icon: <BookHeart aria-hidden="true" />,
            keywords: [t('command.keywordDiary')],
            onSelect: go(`/diario/${todayKeyNow()}`),
          },
          ...(pending.isPending
            ? []
            : [
                {
                  id: 'go-review',
                  label: t('command.review'),
                  icon: <CalendarCheck aria-hidden="true" />,
                  keywords: [t('command.keywordReview')],
                  onSelect: go(`/revisao/${pending.data?.weekStart ?? weekStartNow()}`),
                },
              ]),
          {
            id: 'go-year',
            label: t('command.myYear'),
            icon: <CalendarDays aria-hidden="true" />,
            keywords: [t('command.keywordYear')],
            onSelect: go(`/meu-ano/${String(currentYearNow())}`),
          },
          {
            id: 'new-trip',
            label: t('travel.list.create'),
            icon: <Plane aria-hidden="true" />,
            keywords: [t('travel.nav.trips'), t('travel.activity.trip')],
            onSelect: go('/viagens/nova'),
          },
          {
            id: 'new-finance-transaction',
            label: t('palette.commands.newTransaction'),
            icon: <Plus aria-hidden="true" />,
            keywords: [t('palette.keywords.newTransaction')],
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
            id: 'go-ai-approvals',
            label: t('ai.command.approvals'),
            icon: <ShieldCheck aria-hidden="true" />,
            keywords: [
              t('ai.command.keywordAi'),
              t('ai.command.keywordApprove'),
              t('ai.command.keywordMcp'),
            ],
            onSelect: go('/ia/pedidos'),
          },
          {
            id: 'go-ai-activity',
            label: t('ai.command.activity'),
            icon: <Bot aria-hidden="true" />,
            keywords: [t('ai.command.keywordAi'), t('ai.command.keywordMcp')],
            onSelect: go('/ia/atividade'),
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
        id: 'people',
        heading: t('people.pages.title'),
        items: [
          {
            id: 'new-person',
            label: t('people.inicio.paletteNewPerson'),
            icon: <UserPlus aria-hidden="true" />,
            keywords: [t('people.pages.title'), t('people.quickCreate.title')],
            onSelect: () => {
              setQuickCreateOpen(true);
            },
          },
          {
            id: 'go-people',
            label: t('people.inicio.paletteGoPeople'),
            icon: <UsersRound aria-hidden="true" />,
            keywords: [t('people.pages.title')],
            onSelect: go('/pessoas'),
          },
          {
            id: 'go-people-to-contact',
            label: t('people.inicio.paletteToContact'),
            icon: <AlarmClock aria-hidden="true" />,
            keywords: [t('people.pages.title'), t('people.area.toContact')],
            onSelect: go('/pessoas/a-contatar'),
          },
          {
            id: 'go-people-birthdays',
            label: t('people.inicio.paletteBirthdays'),
            icon: <Cake aria-hidden="true" />,
            keywords: [t('people.pages.title'), t('people.area.birthdays')],
            onSelect: go('/pessoas/aniversarios'),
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
      ...searchAllGroup,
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
    pending.data,
    pending.isPending,
    recents.data,
    saveRecent,
  ]);

  return (
    <>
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
      <QuickCreatePerson
        open={quickCreateOpen}
        onOpenChange={setQuickCreateOpen}
        circles={circles.data?.items ?? []}
      />
    </>
  );
}
