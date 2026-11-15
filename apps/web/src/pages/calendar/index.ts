/**
 * Bloco lazy da área de Calendário (contrato da fase 2, seções 7.1 e 9.5). O `router.tsx`
 * importa daqui, então a Tela Inicial não baixa nada desta área até alguém abrir
 * `/calendario`. Tarefas e Rotinas são abas da mesma área (decisão 11 do dono) e chegam
 * pelos próprios módulos (`tasks-page.tsx` e `routines-page.tsx`), também por import lazy.
 */
export {
  CalendarArea,
  CalendarPage,
  type CalendarCreateRequest,
  type CalendarPageProps,
  type CalendarViewProps,
  type CalendarViews,
  type EventDialogHostProps,
  type EventDialogRequest,
} from './calendar-shell.tsx';
export { CalendarSidebar } from './calendar-sidebar.tsx';
export { CalendarToolbar } from './calendar-toolbar.tsx';
