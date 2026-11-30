import type { HomeCardId } from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import {
  Bell,
  BookHeart,
  CalendarDays,
  CloudSun,
  Flag,
  FolderKanban,
  Inbox,
  Plane,
  Quote,
  Sparkles,
  Sprout,
  SquareCheck,
  Target,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

export interface HomeCardMeta {
  readonly title: MessageKey;
  readonly icon: LucideIcon;
  readonly note?: MessageKey;
}

export const HOME_CARD_META: Record<HomeCardId, HomeCardMeta> = {
  capture: { title: 'home.cards.capture', icon: Inbox },
  journal: {
    title: 'home.cards.journal',
    icon: BookHeart,
    note: 'home.editor.always',
  },
  agenda: { title: 'home.cards.agenda', icon: CalendarDays },
  tasks: { title: 'home.cards.tasks', icon: SquareCheck },
  focus: {
    title: 'home.cards.focus',
    icon: Target,
    note: 'home.editor.withoutData',
  },
  habits: { title: 'home.cards.habits', icon: Sprout },
  finance: {
    title: 'home.cards.finance',
    icon: Wallet,
    note: 'home.editor.withoutData',
  },
  goals: {
    title: 'home.cards.goals',
    icon: Flag,
    note: 'home.editor.withoutData',
  },
  projects: { title: 'home.cards.projects', icon: FolderKanban },
  people: { title: 'home.cards.people', icon: Users },
  trip: { title: 'home.cards.trip', icon: Plane, note: 'home.editor.withoutData' },
  dream: { title: 'home.cards.dream', icon: Sparkles, note: 'home.editor.withoutData' },
  weather: {
    title: 'home.cards.weather',
    icon: CloudSun,
    note: 'home.editor.withoutData',
  },
  quote: { title: 'home.cards.quote', icon: Quote, note: 'home.editor.withoutData' },
  reminders: { title: 'home.cards.reminders', icon: Bell },
};
