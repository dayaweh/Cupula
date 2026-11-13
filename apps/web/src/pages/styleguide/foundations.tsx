import {
  formatCurrency,
  formatDate,
  formatDateLong,
  formatNumber,
  formatPercent,
  formatRelativeDate,
  formatTime,
  type MessageKey,
} from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { AREA_IDS, AreaSeal, Button, Card, cn } from '@cupula/ui';
import {
  Bell,
  Check,
  ChevronDown,
  Copy,
  Info,
  Menu,
  Monitor,
  Moon,
  PanelLeft,
  Pencil,
  Plus,
  Search,
  Settings,
  Star,
  Sun,
  Trash2,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { AREAS } from '../../areas.ts';
import { Demo, Section, TokenLabel, useTokenValues } from './kit.tsx';

/* ---------- Cores ---------- */

const colorGroups = [
  {
    key: 'styleguide.colors.surfaces',
    tokens: ['--paper', '--paper-deep', '--surface', '--surface-2', '--surface-3'],
  },
  { key: 'styleguide.colors.text', tokens: ['--ink', '--ink-2', '--ink-3'] },
  { key: 'styleguide.colors.borders', tokens: ['--line', '--line-strong', '--control'] },
  {
    key: 'styleguide.colors.accent',
    tokens: [
      '--action',
      '--action-strong',
      '--on-action',
      '--action-soft',
      '--action-ink',
      '--focus',
    ],
  },
  {
    key: 'styleguide.colors.status',
    tokens: [
      '--success-soft',
      '--success-mid',
      '--success-ink',
      '--warning-soft',
      '--warning-mid',
      '--warning-ink',
      '--danger-soft',
      '--danger-mid',
      '--danger-ink',
      '--danger',
      '--danger-strong',
      '--on-danger',
      '--info-soft',
      '--info-mid',
      '--info-ink',
    ],
  },
  {
    key: 'styleguide.colors.materials',
    tokens: ['--grain', '--selection', '--veil', '--code'],
  },
] as const satisfies readonly { key: MessageKey; tokens: readonly string[] }[];

const allColorTokens = colorGroups.flatMap((group) => [...group.tokens]);

function Swatch({ token, value, fallback }: { token: string; value: string; fallback: string }) {
  return (
    <li className="grid min-w-0 gap-2">
      {/* O estilo em linha só aponta para o token: a cor continua vindo do arquivo de tokens. */}
      <span
        aria-hidden="true"
        className="block h-14 rounded-md border border-line-strong shadow-relief"
        style={{ background: `var(${token})` }}
      />
      <TokenLabel name={token} value={value} fallback={fallback} />
    </li>
  );
}

export function ColorsSection() {
  const t = useT();
  const valueOf = useTokenValues(allColorTokens);
  return (
    <Section
      id="cores"
      title={t('styleguide.sections.colors')}
      intro={t('styleguide.colors.intro')}
    >
      {colorGroups.map((group) => (
        <div key={group.key} className="grid gap-3">
          <h3 className="text-sm font-medium text-ink-3">{t(group.key)}</h3>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 lg:grid-cols-5">
            {group.tokens.map((token) => (
              <Swatch
                key={token}
                token={token}
                value={valueOf(token)}
                fallback={t('styleguide.unavailable')}
              />
            ))}
          </ul>
        </div>
      ))}
    </Section>
  );
}

/* ---------- Cores por área ---------- */

const areaTones = [
  { tone: 'soft', key: 'styleguide.areas.soft' },
  { tone: 'mid', key: 'styleguide.areas.mid' },
  { tone: 'deep', key: 'styleguide.areas.deep' },
  { tone: 'wash', key: 'styleguide.areas.wash' },
] as const satisfies readonly { tone: string; key: MessageKey }[];

const allAreaTokens = AREA_IDS.flatMap((id) => areaTones.map(({ tone }) => `--area-${id}-${tone}`));

export function AreasSection() {
  const t = useT();
  const valueOf = useTokenValues(allAreaTokens);
  return (
    <Section id="areas" title={t('styleguide.sections.areas')} intro={t('styleguide.areas.intro')}>
      <ul className="grid gap-4 lg:grid-cols-2">
        {AREAS.map((area) => {
          const Icon = area.icon;
          return (
            <li key={area.id}>
              <Card data-area={area.id} className="grid gap-4">
                <div className="flex items-center gap-3">
                  <AreaSeal size="md">
                    <Icon aria-hidden="true" />
                  </AreaSeal>
                  <span className="font-display text-lg font-medium text-area-deep">
                    {t(area.labelKey)}
                  </span>
                </div>
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {areaTones.map(({ tone, key }) => {
                    const token = `--area-${area.id}-${tone}`;
                    return (
                      <li key={tone} className="grid min-w-0 content-start gap-1.5">
                        <span
                          aria-hidden="true"
                          className="block h-10 rounded-sm border border-line"
                          style={{ background: `var(${token})` }}
                        />
                        <span className="text-xs font-medium text-ink-2">{t(key)}</span>
                        <TokenLabel
                          name={token}
                          value={valueOf(token)}
                          fallback={t('styleguide.unavailable')}
                        />
                      </li>
                    );
                  })}
                </ul>
              </Card>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/* ---------- Tipografia ---------- */

// Classes escritas por extenso: o Tailwind só gera o que encontra no código.
const typeScale = [
  { token: '--text-5xl', className: 'text-5xl', display: true },
  { token: '--text-4xl', className: 'text-4xl', display: true },
  { token: '--text-3xl', className: 'text-3xl', display: true },
  { token: '--text-2xl', className: 'text-2xl', display: true },
  { token: '--text-xl', className: 'text-xl', display: true },
  { token: '--text-lg', className: 'text-lg', display: false },
  { token: '--text-base', className: 'text-base', display: false },
  { token: '--text-md', className: 'text-md', display: false },
  { token: '--text-sm', className: 'text-sm', display: false },
  { token: '--text-xs', className: 'text-xs', display: false },
  { token: '--text-2xs', className: 'text-2xs', display: false },
] as const;

const weights = [
  { className: 'font-light', key: 'styleguide.type.weightLight' },
  { className: 'font-normal', key: 'styleguide.type.weightNormal' },
  { className: 'font-medium', key: 'styleguide.type.weightMedium' },
  { className: 'font-semibold', key: 'styleguide.type.weightSemibold' },
] as const satisfies readonly { className: string; key: MessageKey }[];

// Data fixa para os exemplos não mudarem a cada visita: 12/11/2026, 14:05 em São Paulo.
const SAMPLE_DATE = Date.UTC(2026, 10, 12, 17, 5);
const SAMPLE_PAST = Date.UTC(2026, 10, 9, 15, 0);

export function TypeSection() {
  const t = useT();
  const valueOf = useTokenValues(typeScale.map((step) => step.token));
  const formats = [
    { key: 'styleguide.type.formatDate', value: formatDate(SAMPLE_DATE) },
    { key: 'styleguide.type.formatDateLong', value: formatDateLong(SAMPLE_DATE) },
    { key: 'styleguide.type.formatTime', value: formatTime(SAMPLE_DATE) },
    {
      key: 'styleguide.type.formatRelative',
      value: formatRelativeDate(SAMPLE_PAST, SAMPLE_DATE),
    },
    { key: 'styleguide.type.formatCurrency', value: formatCurrency(123456) },
    { key: 'styleguide.type.formatNumber', value: formatNumber(18400.5) },
    { key: 'styleguide.type.formatPercent', value: formatPercent(0.256) },
  ] as const satisfies readonly { key: MessageKey; value: string }[];

  return (
    <Section
      id="tipografia"
      title={t('styleguide.sections.type')}
      intro={t('styleguide.type.intro')}
    >
      <ul className="grid gap-4">
        {typeScale.map((step) => (
          <li
            key={step.token}
            className="grid items-baseline gap-x-6 gap-y-1 sm:grid-cols-[9rem_minmax(0,1fr)]"
          >
            <TokenLabel
              name={step.token}
              value={valueOf(step.token)}
              fallback={t('styleguide.unavailable')}
            />
            <span
              className={cn(
                'min-w-0 truncate text-ink',
                step.className,
                step.display ? 'font-display font-normal' : 'font-sans',
              )}
            >
              {t('styleguide.type.display')}
            </span>
          </li>
        ))}
      </ul>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="grid content-start gap-4">
          <p className="max-w-[60ch] text-base text-ink">{t('styleguide.type.body')}</p>
          <p className="font-display text-xl text-ink-2 italic">{t('styleguide.type.italic')}</p>
          <Demo title={t('styleguide.type.weights')}>
            {weights.map((weight) => (
              <span key={weight.key} className={cn('text-lg text-ink', weight.className)}>
                {t(weight.key)}
              </span>
            ))}
          </Demo>
        </div>
        <div className="grid content-start gap-4">
          <Demo title={t('styleguide.type.tabular')} className="grid justify-items-end gap-0">
            <span className="text-lg tabular-nums">{formatCurrency(111111)}</span>
            <span className="text-lg tabular-nums">{formatCurrency(888888)}</span>
          </Demo>
          <Demo title={t('styleguide.type.proportional')} className="grid justify-items-end gap-0">
            <span className="text-lg">{formatCurrency(111111)}</span>
            <span className="text-lg">{formatCurrency(888888)}</span>
          </Demo>
          <div className="grid gap-2">
            <h3 className="text-sm font-medium text-ink-3">{t('styleguide.type.formats')}</h3>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-1.5 text-md">
              {formats.map((format) => (
                <div key={format.key} className="contents">
                  <dt className="text-ink-3">{t(format.key)}</dt>
                  <dd className="text-ink tabular-nums">{format.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>
    </Section>
  );
}

/* ---------- Espaçamento, raios, sombras ---------- */

const spacingSteps = [
  { name: '1', className: 'w-1' },
  { name: '2', className: 'w-2' },
  { name: '3', className: 'w-3' },
  { name: '4', className: 'w-4' },
  { name: '6', className: 'w-6' },
  { name: '8', className: 'w-8' },
  { name: '12', className: 'w-12' },
  { name: '16', className: 'w-16' },
  { name: '24', className: 'w-24' },
] as const;

const densityTokens = [
  '--control-sm',
  '--control-md',
  '--control-lg',
  '--row',
  '--pad-card',
  '--pad-page',
  '--gap-stack',
  '--text-body',
] as const;

export function SpacingSection() {
  const t = useT();
  const valueOf = useTokenValues(densityTokens);
  return (
    <Section
      id="espacamento"
      title={t('styleguide.sections.spacing')}
      intro={t('styleguide.spacing.intro')}
    >
      <div className="grid gap-8 lg:grid-cols-2">
        <div className="grid content-start gap-3">
          <h3 className="text-sm font-medium text-ink-3">{t('styleguide.spacing.scale')}</h3>
          <ul className="grid gap-2">
            {spacingSteps.map((step) => (
              <li key={step.name} className="flex items-center gap-4">
                <span className="w-6 text-right font-mono text-2xs text-ink-3">{step.name}</span>
                <span
                  aria-hidden="true"
                  className={cn('h-3 rounded-sm bg-area-mid', step.className)}
                />
              </li>
            ))}
          </ul>
        </div>
        <div className="grid content-start gap-3">
          <h3 className="text-sm font-medium text-ink-3">{t('styleguide.spacing.density')}</h3>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
            {densityTokens.map((token) => (
              <li key={token}>
                <TokenLabel
                  name={token}
                  value={valueOf(token)}
                  fallback={t('styleguide.unavailable')}
                />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Section>
  );
}

const radii = [
  { token: '--radius-sm', className: 'rounded-sm' },
  { token: '--radius-md', className: 'rounded-md' },
  { token: '--radius-lg', className: 'rounded-lg' },
  { token: '--radius-xl', className: 'rounded-xl' },
  { token: '--radius-full', className: 'rounded-full' },
] as const;

export function RadiusSection() {
  const t = useT();
  const valueOf = useTokenValues(radii.map((radius) => radius.token));
  return (
    <Section
      id="raios"
      title={t('styleguide.sections.radius')}
      intro={t('styleguide.radius.intro')}
    >
      <ul className="grid grid-cols-2 gap-5 sm:grid-cols-5">
        {radii.map((radius) => (
          <li key={radius.token} className="grid gap-2">
            <span
              aria-hidden="true"
              className={cn(
                'block h-16 border border-line-strong bg-surface shadow-card',
                radius.className,
              )}
            />
            <TokenLabel
              name={radius.token}
              value={valueOf(radius.token)}
              fallback={t('styleguide.unavailable')}
            />
          </li>
        ))}
      </ul>
    </Section>
  );
}

const shadows = [
  { name: 'shadow-relief', className: 'shadow-relief' },
  { name: 'shadow-1', className: 'shadow-1' },
  { name: 'shadow-card', className: 'shadow-card' },
  { name: 'shadow-2', className: 'shadow-2' },
  { name: 'shadow-raised', className: 'shadow-raised' },
  { name: 'shadow-3', className: 'shadow-3' },
] as const;

export function ShadowsSection() {
  const t = useT();
  return (
    <Section
      id="sombras"
      title={t('styleguide.sections.shadows')}
      intro={t('styleguide.shadows.intro')}
    >
      <ul className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-6">
        {shadows.map((shadow) => (
          <li key={shadow.name} className="grid gap-3">
            <span
              aria-hidden="true"
              className={cn(
                'block h-20 rounded-lg border border-line bg-surface',
                shadow.className,
              )}
            />
            <span className="font-mono text-2xs text-ink">{shadow.name}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/* ---------- Movimento ---------- */

const motionTokens = ['--dur-1', '--dur-2', '--dur-3', '--dur-spring', '--dur-atmosphere'] as const;

export function MotionSection() {
  const t = useT();
  const valueOf = useTokenValues(motionTokens);
  const [moved, setMoved] = useState(false);
  const track = 'relative h-8 rounded-full border border-line bg-surface-2';
  const dot = cn(
    'absolute top-1 left-1 size-6 rounded-full bg-action transition-[left] duration-(--dur-spring)',
    moved && 'left-[calc(100%-1.75rem)]',
  );
  return (
    <Section
      id="movimento"
      title={t('styleguide.sections.motion')}
      intro={t('styleguide.motion.intro')}
    >
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-5">
        {motionTokens.map((token) => (
          <li key={token}>
            <TokenLabel
              name={token}
              value={valueOf(token)}
              fallback={t('styleguide.unavailable')}
            />
          </li>
        ))}
      </ul>
      <div className="grid max-w-xl gap-3">
        <div className="grid grid-cols-[4rem_minmax(0,1fr)] items-center gap-3">
          <span className="text-sm text-ink-2">{t('styleguide.motion.soft')}</span>
          <div className={track}>
            <span aria-hidden="true" className={cn(dot, 'ease-soft')} />
          </div>
          <span className="text-sm text-ink-2">{t('styleguide.motion.spring')}</span>
          <div className={track}>
            <span aria-hidden="true" className={cn(dot, 'ease-spring')} />
          </div>
        </div>
        <div>
          <Button
            variant="secondary"
            size="sm"
            aria-pressed={moved}
            onClick={() => {
              setMoved((value) => !value);
            }}
          >
            {t('styleguide.motion.play')}
          </Button>
        </div>
      </div>
    </Section>
  );
}

/* ---------- Ícones ---------- */

// O nome mostrado é o identificador do ícone no código, não texto de interface.
const uiIcons: readonly { name: string; icon: LucideIcon }[] = [
  { name: 'Search', icon: Search },
  { name: 'Settings', icon: Settings },
  { name: 'Sun', icon: Sun },
  { name: 'Moon', icon: Moon },
  { name: 'Monitor', icon: Monitor },
  { name: 'PanelLeft', icon: PanelLeft },
  { name: 'Menu', icon: Menu },
  { name: 'X', icon: X },
  { name: 'Check', icon: Check },
  { name: 'ChevronDown', icon: ChevronDown },
  { name: 'Plus', icon: Plus },
  { name: 'Pencil', icon: Pencil },
  { name: 'Copy', icon: Copy },
  { name: 'Trash2', icon: Trash2 },
  { name: 'Star', icon: Star },
  { name: 'Bell', icon: Bell },
  { name: 'Info', icon: Info },
  { name: 'TriangleAlert', icon: TriangleAlert },
];

export function IconsSection() {
  const t = useT();
  return (
    <Section id="icones" title={t('styleguide.sections.icons')} intro={t('styleguide.icons.intro')}>
      <ul className="grid grid-cols-3 gap-3 sm:grid-cols-6 lg:grid-cols-9">
        {AREAS.map((area) => {
          const Icon = area.icon;
          return (
            <li key={area.id} className="grid justify-items-center gap-2 text-center">
              <AreaSeal area={area.id} size="lg">
                <Icon aria-hidden="true" />
              </AreaSeal>
              <span className="text-xs text-ink-2">{t(area.labelKey)}</span>
            </li>
          );
        })}
      </ul>
      <ul className="grid grid-cols-3 gap-3 sm:grid-cols-6 lg:grid-cols-9">
        {uiIcons.map(({ name, icon: Icon }) => (
          <li key={name} className="grid justify-items-center gap-2 text-center">
            <span className="grid size-12 place-items-center rounded-lg border border-line bg-surface text-ink-2">
              <Icon aria-hidden="true" className="size-5" />
            </span>
            <span className="font-mono text-2xs text-ink-3">{name}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
