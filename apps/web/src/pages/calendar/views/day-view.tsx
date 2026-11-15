import { TimeGridView, type WeekViewProps } from './week-view.tsx';

/**
 * Visão de dia (contrato da fase 2, seções 7.3, 7.5, 7.6 e 7.7).
 *
 * A grade é a mesma da semana (`TimeGridView`, em `week-view.tsx`), com `timeGridDay` no
 * FullCalendar: o que muda é a janela, que aqui é um dia só. Reaproveitar a implementação
 * garante que arrastar, deslocamento desenhado, conflito de fuso, rotina como bloco e a
 * lista de 360 px (que aqui vira lista de horários) se comportem igual nas duas visões.
 *
 * No celular esta é a visão que a casca abre no lugar da grade (7.7), com um item por
 * horário.
 */

/** As props da semana menos `weekStartsOn`: um dia não começa semana nenhuma. */
export type DayViewProps = Omit<WeekViewProps, 'weekStartsOn'>;

export function DayView(props: DayViewProps) {
  return <TimeGridView {...props} mode="day" weekStartsOn={0} />;
}
