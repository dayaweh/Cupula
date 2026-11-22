import type { TaskCreateInput, TaskDetail, TaskUpdateInput } from '@cupula/contracts';
import type { TaskFormValues } from './task-dialog.tsx';

export function editValues(detail: TaskDetail): TaskFormValues {
  return {
    title: detail.title,
    notes: detail.notes,
    dueAt: detail.dueAt,
    dueDate: detail.dueDate,
    priority: detail.priority,
    rrule: detail.rrule,
    estimateMinutes: detail.estimateMinutes,
    reminderOffsetMinutes: detail.reminderOffsetMinutes,
    tagIds: detail.tagIds,
    people: detail.people ?? null,
  };
}

export function createValues(dueDate: string | null): TaskFormValues {
  return {
    title: '',
    notes: null,
    dueAt: null,
    dueDate,
    priority: 'none',
    rrule: null,
    estimateMinutes: null,
    reminderOffsetMinutes: null,
    tagIds: [],
    people: [],
  };
}

export function updateInput(values: TaskFormValues, baseRevision: number): TaskUpdateInput {
  return {
    baseRevision,
    title: values.title,
    notes: values.notes,
    dueAt: values.dueAt,
    dueDate: values.dueDate,
    priority: values.priority,
    rrule: values.rrule,
    estimateMinutes: values.estimateMinutes,
    reminderOffsetMinutes: values.reminderOffsetMinutes,
    tagIds: [...values.tagIds],
    ...(values.people === null ? {} : { personIds: values.people.map((person) => person.id) }),
  };
}

export function createInput(values: TaskFormValues): TaskCreateInput {
  return {
    title: values.title,
    notes: values.notes,
    dueAt: values.dueAt,
    dueDate: values.dueDate,
    priority: values.priority,
    rrule: values.rrule,
    estimateMinutes: values.estimateMinutes,
    reminderOffsetMinutes: values.reminderOffsetMinutes,
    tagIds: [...values.tagIds],
    ...(values.people === null ? {} : { personIds: values.people.map((person) => person.id) }),
  };
}
