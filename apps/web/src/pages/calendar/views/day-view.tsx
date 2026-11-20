import { TimeGridView, type WeekViewProps } from './week-view.tsx';

export type DayViewProps = Omit<WeekViewProps, 'weekStartsOn'>;

export function DayView(props: DayViewProps) {
  return <TimeGridView {...props} mode="day" weekStartsOn={0} />;
}
