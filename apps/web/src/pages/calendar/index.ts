/**
 * Bloco lazy da área de Calendário (contrato da fase 2, seções 7.1 e 9.5). O `router.tsx`
 * importa daqui, então a Tela Inicial não baixa nada desta área até alguém abrir
 * `/calendario`. Tarefas e Rotinas são abas da mesma área (decisão 11 do dono).
 */
export {
  CalendarArea,
  CalendarPage,
  CalendarRoutinesPage,
  CalendarTasksPage,
  type CalendarCreateSlotProps,
  type CalendarViewProps,
  type CalendarViews,
} from './calendar-shell.tsx';
export { CalendarSidebar } from './calendar-sidebar.tsx';
export { CalendarToolbar } from './calendar-toolbar.tsx';
