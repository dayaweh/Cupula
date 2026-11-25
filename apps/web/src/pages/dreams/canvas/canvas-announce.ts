import type { Translate } from '@cupula/i18n';

export type CanvasAnnouncement =
  | { readonly type: 'move' }
  | { readonly type: 'rotate'; readonly degrees: number }
  | { readonly type: 'resize' }
  | { readonly type: 'layer' }
  | { readonly type: 'delete' }
  | { readonly type: 'deselect' }
  | { readonly type: 'undo' }
  | { readonly type: 'redo' }
  | null;

export function canvasAnnouncement(action: CanvasAnnouncement, t: Translate): string | null {
  if (action === null) return null;
  switch (action.type) {
    case 'move':
      return t('dreamCanvas.moved');
    case 'rotate':
      return t('dreamCanvas.rotated', { degrees: action.degrees });
    case 'resize':
      return t('dreamCanvas.resized');
    case 'layer':
      return t('dreamCanvas.layered');
    case 'delete':
      return t('dreamCanvas.deleted');
    case 'deselect':
      return t('dreamCanvas.deselected');
    case 'undo':
      return t('dreamCanvas.undone');
    case 'redo':
      return t('dreamCanvas.redone');
  }
}
