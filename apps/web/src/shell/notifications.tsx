import type { Notification } from '@cupula/contracts';
import { formatDateTime, formatRelativeDate, formatTime } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  EmptyState,
  ErrorState,
  IconButton,
  InboxIllustration,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Skeleton,
  cn,
} from '@cupula/ui';
import { Bell, Check } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { describeError, useErrorToast } from '../api/feedback.ts';
import {
  UNREAD_LIMIT,
  useMarkNotificationRead,
  useRecentNotifications,
  useUnreadNotifications,
} from '../api/hooks.ts';

const APPROVALS_LINK = '/ia/pedidos';

interface NotificationRowProps {
  readonly notification: Notification;
  readonly onNavigate?: (() => void) | undefined;
}

function NotificationRow({ notification, onNavigate }: NotificationRowProps) {
  const t = useT();
  const markRead = useMarkNotificationRead();
  const notifyError = useErrorToast();
  const unread = notification.readAt === null;

  const content = (
    <>
      <p className={cn('text-md text-ink', unread && 'font-semibold')}>
        {unread ? <span className="sr-only">{t('notifications.unread')}: </span> : null}
        <bdi>{notification.title}</bdi>
      </p>
      {notification.body ? (
        <p className="text-sm text-pretty text-ink-2">
          <bdi>{notification.body}</bdi>
        </p>
      ) : null}
      <time
        dateTime={new Date(notification.createdAt).toISOString()}
        title={formatDateTime(notification.createdAt)}
        className="text-xs text-ink-3"
      >
        {t('common.dateAtTime', {
          date: formatRelativeDate(notification.createdAt),
          time: formatTime(notification.createdAt),
        })}
      </time>
      {notification.link?.split('?')[0] === APPROVALS_LINK ? (
        <span className="text-sm font-medium text-action-ink">
          {t('ai.notifications.viewApproval')}
        </span>
      ) : null}
    </>
  );

  return (
    <li className="flex items-start gap-3 rounded-md px-2 py-2.5">
      <span
        aria-hidden="true"
        className={cn(
          'mt-1.5 size-2 shrink-0 rounded-full',
          unread ? 'bg-action' : 'bg-line-strong',
        )}
      />
      {notification.link ? (
        <Link
          to={notification.link}
          onClick={onNavigate}
          className="grid min-w-0 flex-1 gap-0.5 rounded-sm text-inherit hover:text-ink-2 focus-visible:outline-2 focus-visible:outline-focus"
        >
          {content}
        </Link>
      ) : (
        <div className="grid min-w-0 flex-1 gap-0.5">{content}</div>
      )}
      {unread ? (
        <IconButton
          size="sm"
          label={t('notifications.markReadOf', { title: notification.title })}
          title={t('notifications.markRead')}
          loading={markRead.isPending}
          onClick={() => {
            markRead.mutate(notification.id, {
              onError: (error) => {
                notifyError(error, t('notifications.readFailed'));
              },
            });
          }}
        >
          <Check aria-hidden="true" />
        </IconButton>
      ) : null}
    </li>
  );
}

function NotificationList({ onNavigate }: { onNavigate?: (() => void) | undefined }) {
  const t = useT();
  const recent = useRecentNotifications(true);

  if (recent.isPending) {
    return (
      <div role="status" aria-label={t('notifications.loading')} className="grid gap-3 py-2">
        <Skeleton className="w-3/4" />
        <Skeleton className="w-1/2" />
        <Skeleton className="w-2/3" />
      </div>
    );
  }
  if (recent.isError) {
    return (
      <ErrorState
        size="sm"
        title={t('notifications.errorTitle')}
        description={describeError(recent.error, t)}
        action={
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              void recent.refetch();
            }}
          >
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  if (recent.data.items.length === 0) {
    return (
      <EmptyState
        size="sm"
        illustration={<InboxIllustration className="illustration" />}
        title={t('notifications.emptyTitle')}
        description={t('notifications.emptyDescription')}
      />
    );
  }
  return (
    <ul className="scroll-area -mx-2 grid max-h-[min(60vh,24rem)] gap-0.5 overflow-y-auto">
      {recent.data.items.map((notification) => (
        <NotificationRow
          key={notification.id}
          notification={notification}
          onNavigate={onNavigate}
        />
      ))}
    </ul>
  );
}

export function NotificationsBell() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const unread = useUnreadNotifications();
  const count = unread.data?.items.length ?? 0;
  const overflow = count >= UNREAD_LIMIT || (unread.data?.nextCursor ?? null) !== null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <IconButton label={t('notifications.open', { count })} className="relative">
          <Bell aria-hidden="true" />
          {count > 0 ? (
            <span
              aria-hidden="true"
              className="absolute -top-0.5 -right-0.5 grid h-[1.125rem] min-w-[1.125rem] place-items-center rounded-full bg-action px-1 text-2xs leading-none font-semibold text-on-action tabular-nums"
            >
              {overflow ? `${UNREAD_LIMIT - 1}+` : count}
            </span>
          ) : null}
        </IconButton>
      </PopoverTrigger>
      <PopoverContent align="end" size="lg" className="max-w-[calc(100vw-1.5rem)] p-4">
        <h2 className="mb-2 font-display text-lg font-medium text-ink">
          {t('notifications.title')}
        </h2>
        <NotificationList
          onNavigate={() => {
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
