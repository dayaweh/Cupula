import { useT } from '@cupula/i18n/react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconButton,
} from '@cupula/ui';
import { CircleUserRound, Lock, LogOut } from 'lucide-react';
import { useSessionActions } from './session-actions.ts';

/** Menu da sessão no cabeçalho: bloquear agora e sair. */
export function UserMenu() {
  const t = useT();
  const { lockNow, signOut } = useSessionActions();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton label={t('nav.userMenu')}>
          <CircleUserRound aria-hidden="true" />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={lockNow}>
          <Lock aria-hidden="true" />
          {t('nav.lockNow')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={signOut}>
          <LogOut aria-hidden="true" />
          {t('nav.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
