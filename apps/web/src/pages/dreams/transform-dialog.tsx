import { useT } from '@cupula/i18n/react';
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle } from '@cupula/ui';

export interface TransformDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly dreamId: string;
}

export function TransformDialog({ open, onOpenChange }: TransformDialogProps) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')}>
        <DialogTitle>{t('dreams.transform.title')}</DialogTitle>
        <DialogDescription>{t('dreams.transform.description')}</DialogDescription>
        <p className="mt-4 text-sm text-ink-3">{t('dreams.transform.pending')}</p>
        <div className="mt-4 flex justify-end">
          <Button
            variant="secondary"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('common.close')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
