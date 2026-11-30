import { useT } from '@cupula/i18n/react';
import { AreaSeal, IconButton, Tooltip, cn } from '@cupula/ui';
import { BookHeart, History, PanelLeft, Settings, X } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import { ACTIVITY_PATH, AREAS, SETTINGS_PATH } from '../areas.ts';
import { BrandMark } from './brand-mark.tsx';

const itemClass =
  'group flex min-h-row items-center gap-3 rounded-md border border-transparent py-1 pr-2 pl-1.5 text-md font-medium whitespace-nowrap text-ink-2 ' +
  'transition-[background-color,color,border-color,box-shadow] duration-(--dur-1) ease-soft hover:bg-surface-3 hover:text-ink ' +
  'aria-[current=page]:border-line aria-[current=page]:bg-surface aria-[current=page]:text-ink aria-[current=page]:shadow-card';

const sealMotion =
  'transition-[rotate,scale] duration-(--dur-spring) ease-spring group-hover:scale-105 group-hover:-rotate-6';

interface NavItemProps {
  to: string;
  label: string;
  collapsed: boolean;
  onNavigate?: (() => void) | undefined;
  children: ReactNode;
}

function NavItem({ to, label, collapsed, onNavigate, children }: NavItemProps) {
  const link = (
    <NavLink
      to={to}
      end={to === '/'}
      onClick={onNavigate}
      className={cn(itemClass, collapsed && 'justify-center px-1.5')}
    >
      {children}
      <span className={cn('min-w-0 flex-1 truncate', collapsed && 'sr-only')}>{label}</span>
    </NavLink>
  );
  return collapsed ? (
    <Tooltip content={label} side="right">
      {link}
    </Tooltip>
  ) : (
    link
  );
}

export interface SidebarProps {
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  onClose?: () => void;
  onNavigate?: () => void;
}

export function Sidebar({
  collapsed = false,
  onToggleCollapsed,
  onClose,
  onNavigate,
}: SidebarProps) {
  const t = useT();
  return (
    <div
      className={cn(
        'paper-grain flex h-full flex-col gap-4 bg-paper-deep px-3 pt-4 pb-3',
        collapsed && 'items-center',
      )}
    >
      <div
        className={cn(
          'flex min-h-9 items-center justify-between gap-2',
          collapsed ? 'flex-col gap-3' : 'pl-2',
        )}
      >
        <Link
          to="/"
          onClick={onNavigate}
          aria-label={t('nav.brandHome')}
          className="inline-flex items-center gap-2 rounded-md font-display text-xl font-medium text-ink"
        >
          <BrandMark className="size-6 text-action" />
          <span className={cn(collapsed && 'sr-only')}>{t('app.name')}</span>
        </Link>
        {onToggleCollapsed ? (
          <IconButton
            label={collapsed ? t('nav.expand') : t('nav.collapse')}
            aria-expanded={!collapsed}
            aria-controls="barra-lateral"
            size="sm"
            onClick={onToggleCollapsed}
          >
            <PanelLeft aria-hidden="true" className={cn(collapsed && '-scale-x-100')} />
          </IconButton>
        ) : null}
        {onClose ? (
          <IconButton label={t('nav.closeMenu')} size="sm" onClick={onClose}>
            <X aria-hidden="true" />
          </IconButton>
        ) : null}
      </div>

      <nav
        aria-label={t('nav.main')}
        className="scroll-area -mx-1 min-h-0 flex-1 overflow-y-auto px-1"
      >
        <ul className="grid gap-0.5">
          {AREAS.map((area) => {
            const Icon = area.icon;
            return (
              <Fragment key={area.id}>
                <li>
                  <NavItem
                    to={area.path}
                    label={t(area.labelKey)}
                    collapsed={collapsed}
                    onNavigate={onNavigate}
                  >
                    <AreaSeal area={area.id} className={sealMotion}>
                      <Icon aria-hidden="true" />
                    </AreaSeal>
                  </NavItem>
                </li>
                {area.id === 'notes' ? (
                  <li>
                    <NavItem
                      to="/diario"
                      label={t('nav.diary')}
                      collapsed={collapsed}
                      onNavigate={onNavigate}
                    >
                      <AreaSeal area="notes" className={sealMotion}>
                        <BookHeart aria-hidden="true" />
                      </AreaSeal>
                    </NavItem>
                  </li>
                ) : null}
              </Fragment>
            );
          })}
        </ul>
      </nav>

      <div className={cn('grid gap-0.5 border-t border-line pt-2', collapsed ? 'w-full' : '')}>
        <NavItem
          to={ACTIVITY_PATH}
          label={t('nav.activity')}
          collapsed={collapsed}
          onNavigate={onNavigate}
        >
          <span className="grid size-7 shrink-0 place-items-center text-ink-3 group-hover:text-ink">
            <History aria-hidden="true" className="size-[18px]" />
          </span>
        </NavItem>
        <NavItem
          to={SETTINGS_PATH}
          label={t('nav.settings')}
          collapsed={collapsed}
          onNavigate={onNavigate}
        >
          <span className="grid size-7 shrink-0 place-items-center text-ink-3 group-hover:text-ink">
            <Settings aria-hidden="true" className="size-[18px]" />
          </span>
        </NavItem>
      </div>
    </div>
  );
}
