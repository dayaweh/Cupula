/**
 * Bloco lazy da área de Metas e Hábitos (contrato da fase 4, seção 7.1). O `router.tsx`
 * importa daqui, então a Tela Inicial não baixa nada desta área até alguém abrir `/metas`.
 * Cada tela vive no próprio módulo; as pistas D3 (hábitos e Hoje), D4 (metas) e D5 (Roda)
 * editam só os seus arquivos.
 */
export { GoalsArea } from './goals-area.tsx';
export { GoalsTodayPage } from './today-page.tsx';
export { HabitsPage } from './habits-page.tsx';
export { HabitDetailPage } from './habit-detail-page.tsx';
export { GoalsListPage } from './goals-list-page.tsx';
export { GoalDetailPage } from './goal-detail-page.tsx';
export { LifeWheelPage } from './life-wheel-page.tsx';
