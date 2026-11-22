import type { TravelChecklistTemplate } from '@cupula/contracts';

export interface ChecklistProgressInput {
  readonly items: readonly { readonly checked: boolean }[];
}

export interface ChecklistProgress {
  readonly checkedCount: number;
  readonly itemCount: number;
  readonly percent: number;
}

export function progress(checklist: ChecklistProgressInput): ChecklistProgress {
  const itemCount = checklist.items.length;
  const checkedCount = checklist.items.filter((item) => item.checked).length;
  return {
    checkedCount,
    itemCount,
    percent: itemCount === 0 ? 0 : Math.round((checkedCount / itemCount) * 100),
  };
}

export interface ChecklistDraftItem {
  readonly title: string;
  readonly position: number;
}

export interface ChecklistDraft {
  readonly name: string;
  readonly templateId: string;
  readonly items: readonly ChecklistDraftItem[];
}

export function applyTemplate(template: TravelChecklistTemplate): ChecklistDraft {
  return {
    name: template.name,
    templateId: template.id,
    items: [...template.items]
      .sort((left, right) => left.position - right.position)
      .map((item, index) => ({ title: item.title, position: index })),
  };
}
