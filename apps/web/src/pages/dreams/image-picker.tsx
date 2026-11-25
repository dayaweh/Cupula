import type { DreamImagePair } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle } from '@cupula/ui';

export interface ImagePickerProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly scope: string | null;
  readonly onPicked?: (pair: DreamImagePair) => void;
}

export function ImagePicker({ open, onOpenChange }: ImagePickerProps) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')}>
        <DialogTitle>{t('dreams.image.title')}</DialogTitle>
        <DialogDescription>{t('dreams.image.pending')}</DialogDescription>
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
