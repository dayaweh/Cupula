import type { DreamBoardDetail } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { useTheme, useToast } from '@cupula/ui';
import type Konva from 'konva';
import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useErrorToast } from '../../../api/feedback.ts';
import type { useCanvasController } from './canvas-controller.ts';
import { paletteForTheme } from './canvas-colors.ts';
import { boundsOf } from './canvas-geometry.ts';
import { CanvasCardScopeProvider } from './canvas-scope.tsx';
import { ExportDialog } from './export-dialog.tsx';
import { runStageExport } from './export-run.ts';
import type { ExportRequest } from './export-render.ts';

const BoardCanvas = lazy(() => import('./board-canvas.tsx'));

class CanvasErrorBoundary extends Component<
  { readonly fallback: ReactNode; readonly children: ReactNode },
  { readonly failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function fontsPromise(): Promise<unknown> | null {
  const fonts = (document as { readonly fonts?: { readonly ready?: unknown } }).fonts;
  const ready = fonts?.ready;
  return ready instanceof Promise ? ready : null;
}

export function useFontsReady(): boolean {
  const [ready, setReady] = useState(() => fontsPromise() === null);
  useEffect(() => {
    const pending = fontsPromise();
    if (pending === null) return;
    let alive = true;
    void pending.then(() => {
      if (alive) setReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);
  return ready;
}

export interface CanvasLazyProps {
  readonly board: DreamBoardDetail;
  readonly controller: ReturnType<typeof useCanvasController>;
  readonly onShowMosaic: () => void;
  readonly exportOpen: boolean;
  readonly onExportOpenChange: (open: boolean) => void;
}

export function CanvasLazy({
  board,
  controller,
  onShowMosaic,
  exportOpen,
  onExportOpenChange,
}: CanvasLazyProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const fontsReady = useFontsReady();
  const stageRef = useRef<Konva.Stage>(null);
  const theme = useTheme();
  const palette = useMemo(() => paletteForTheme(theme.resolved), [theme.resolved]);

  const loading = (
    <section aria-label={t('dreamCanvas.regionLabel')} className="grid gap-3">
      <p className="text-sm text-ink-3">{t('dreamCanvas.loading')}</p>
    </section>
  );

  const failed = (
    <section aria-label={t('dreamCanvas.regionLabel')} className="grid gap-2 px-3 pt-3 pb-3">
      <a
        href="?visao=mosaico"
        className="inline-flex min-h-6 items-center justify-self-start rounded-sm text-sm underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        onClick={(event) => {
          event.preventDefault();
          onShowMosaic();
        }}
      >
        {t('dreamCanvas.skipToMosaic')}
      </a>
      <p role="status" className="text-sm text-ink-2">
        {t('dreamCanvas.loadFailed')}
      </p>
    </section>
  );

  const exportNow = (request: ExportRequest) => {
    const stage = stageRef.current;
    const day = new Date().toISOString().slice(0, 10);
    void (async () => {
      if (stage === null) return;
      try {
        const result = await runStageExport({
          stage,
          board,
          items: controller.items,
          palette,
          request,
          day,
        });
        toast({
          tone: 'success',
          title: t('dreamCanvas.exportDone'),
          description: result.filename,
        });
        onExportOpenChange(false);
      } catch (error) {
        notifyError(error, t('dreamCanvas.exportFailed'));
      }
    })();
  };

  if (!fontsReady) return loading;

  return (
    <>
      <Suspense fallback={loading}>
        <CanvasCardScopeProvider>
          <CanvasErrorBoundary fallback={failed}>
            <BoardCanvas
              board={board}
              controller={controller}
              onShowMosaic={onShowMosaic}
              stageRef={stageRef}
            />
          </CanvasErrorBoundary>
        </CanvasCardScopeProvider>
      </Suspense>
      <ExportDialog
        open={exportOpen}
        onOpenChange={onExportOpenChange}
        board={board}
        bounds={boundsOf(controller.items)}
        readOnly={controller.readOnly}
        onExport={exportNow}
      />
    </>
  );
}
