import { useT } from '@cupula/i18n/react';
import { NavLink } from 'react-router';

const TABS = [
  { key: 'boards', to: '/sonhos/quadros', labelKey: 'dreams.nav.boards', end: false },
  { key: 'all', to: '/sonhos/todos', labelKey: 'dreams.nav.all', end: true },
  { key: 'realized', to: '/sonhos/realizados', labelKey: 'dreams.nav.realized', end: true },
] as const;

const tabClass =
  '-mb-px inline-flex h-10 items-center border-b-2 border-transparent text-md font-medium whitespace-nowrap text-ink-3 ' +
  'transition-[color,border-color] duration-(--dur-1) ease-soft hover:text-ink ' +
  'aria-[current=page]:border-action aria-[current=page]:text-ink max-sm:h-11';

export interface DreamsNavProps {
  readonly active: 'boards' | 'all' | 'realized';
}

export function DreamsNav({ active }: DreamsNavProps) {
  const t = useT();
  return (
    <nav aria-label={t('dreams.nav.label')} className="min-w-0">
      <ul className="scroll-area -mx-4 flex gap-5 overflow-x-auto border-b border-line px-4 sm:-mx-page sm:px-page">
        {TABS.map((tab) => (
          <li key={tab.to}>
            <NavLink
              to={tab.to}
              end={tab.end}
              aria-current={active === tab.key ? 'page' : undefined}
              className={tabClass}
            >
              {t(tab.labelKey)}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
