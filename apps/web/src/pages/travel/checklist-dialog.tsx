import { travelChecklistCreateInputSchema } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Select,
  useToast,
} from '@cupula/ui';
import { useState } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { useCreateTravelChecklist, useTravelChecklistTemplates } from '../../api/travel-hooks.ts';

export interface ChecklistDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly tripId: string;
}

export function ChecklistDialog({ open, onOpenChange, tripId }: ChecklistDialogProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const templates = useTravelChecklistTemplates();
  const create = useCreateTravelChecklist();
  const [name, setName] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const items = templates.data?.items ?? [];

  const submit = () => {
    if (create.isPending) return;
    const parsed = travelChecklistCreateInputSchema.safeParse({
      name,
      templateId: templateId === '' ? null : templateId,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? t('travel.checklist.createFailed'));
      return;
    }
    setError(null);
    create.mutate(
      { tripId, input: parsed.data },
      {
        onSuccess: (checklist) => {
          toast({
            tone: 'success',
            title: t('travel.checklist.created'),
            description: checklist.name,
          });
          onOpenChange(false);
          setName('');
          setTemplateId('');
        },
        onError: (failure) => {
          notifyError(failure, t('travel.checklist.createFailed'));
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')} size="md">
        <DialogHeader>
          <DialogTitle>{t('travel.checklist.addTitle')}</DialogTitle>
          <DialogDescription>{t('travel.checklist.addDescription')}</DialogDescription>
        </DialogHeader>

        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Field label={t('travel.checklist.template')}>
            <Select
              value={templateId}
              onChange={(event) => {
                const value = event.target.value;
                setTemplateId(value);
                const template = items.find((item) => item.id === value);
                if (template !== undefined) setName(template.name);
              }}
            >
              <option value="">{t('travel.checklist.fromScratch')}</option>
              {items.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('travel.checklist.name')} error={error ?? undefined} required>
            <Input
              value={name}
              maxLength={120}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </Field>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              className="max-sm:min-h-11"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="max-sm:min-h-11" loading={create.isPending}>
              {t('travel.checklist.add')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
