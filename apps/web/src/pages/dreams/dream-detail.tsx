import type { Dream, DreamDetail, DreamProgress as DreamProgressData } from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Select,
  useToast,
} from '@cupula/ui';
import { ExternalLink, Pencil, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useCupolas } from '../../api/cupolas-hooks.ts';
import { useAddDreamBoardItem, useDreamBoards } from '../../api/dream-board-hooks.ts';
import {
  useCopyDream,
  useDismissDreamSuggestion,
  useDream,
  useSetDreamImage,
  useUnlinkDream,
  useUnrealizeDream,
  useUpdateDream,
} from '../../api/dream-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { useLifeAreas, useTags } from '../../api/hooks.ts';
import { useCreatePage, useNoteTemplates } from '../../api/notes-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { DeleteDreamDialog } from './delete-dialog.tsx';
import {
  DreamStatusBadge,
  dreamFileSrc,
  dreamStatusLabel,
  formatDreamDayLong,
  horizonLabel,
} from './dream-format.tsx';
import { DreamForm, useNewDreamShortcut } from './dream-form.tsx';
import { DreamProgress } from './dream-progress.tsx';
import { ImagePicker } from './image-picker.tsx';
import { LinkDialog } from './link-dialog.tsx';
import { RealizeDreamDialog } from './realize-dialog.tsx';
import { TransformDialog } from './transform-dialog.tsx';
import { undoLatestActivity } from './dream-undo.ts';

const TARGET_LABEL_KEY = {
  goal: 'dreams.detail.targetGoal',
  project: 'dreams.detail.targetProject',
  travel_trip: 'dreams.detail.targetTravelTrip',
  travel_place: 'dreams.detail.targetTravelPlace',
} as const satisfies Record<DreamProgressData['targetType'], MessageKey>;

function licenseLabel(license: 'cc0' | 'by' | 'by-sa', version: string | null): string {
  if (license === 'cc0') return 'CC0';
  const name = license === 'by' ? 'CC BY' : 'CC BY-SA';
  return version === null ? name : `${name} ${version}`;
}

function DreamCreditLine({ dream }: { readonly dream: DreamDetail }) {
  const t = useT();
  const credit = dream.credit;
  if (credit === null) return null;
  const license =
    credit.license === 'cc0' && credit.creator === null
      ? t('dreams.detail.publicDomain')
      : licenseLabel(credit.license, credit.licenseVersion);
  const label =
    credit.creator === null
      ? t('dreams.detail.creditNoCreator', { license })
      : t('dreams.detail.credit', { creator: credit.creator, license });
  const origin = credit.landingUrl ?? credit.licenseUrl;
  return (
    <div className="grid gap-1">
      <p className="text-xs text-ink-3">
        <bdi>{label}</bdi>
        {origin === null ? null : (
          <>
            {' · '}
            <a
              href={origin}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline decoration-line-strong underline-offset-2 hover:decoration-action"
            >
              ver origem
              <ExternalLink aria-hidden="true" className="size-3" />
            </a>
          </>
        )}
      </p>
      <p className="text-xs text-ink-3">{t('dreams.detail.licenseNote')}</p>
    </div>
  );
}

export function PutOnBoardDialog({
  dreams,
  open,
  onOpenChange,
}: {
  readonly dreams: readonly Dream[];
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const boards = useDreamBoards();
  const add = useAddDreamBoardItem();
  const notifyError = useErrorToast();
  const { toast } = useToast();
  const [selected, setSelected] = useState<readonly string[]>([]);

  const boardList = boards.data?.items ?? [];
  const options = boardList.filter((board) =>
    dreams.some((dream) => dream.cupolaId === board.cupolaId && !dream.boardIds.includes(board.id)),
  );

  const toggle = (id: string, checked: boolean) => {
    setSelected((current) => (checked ? [...current, id] : current.filter((item) => item !== id)));
  };

  const submit = () => {
    void (async () => {
      try {
        let placed = 0;
        for (const boardId of selected) {
          const board = boardList.find((item) => item.id === boardId);
          if (board === undefined) continue;
          for (const dream of dreams) {
            if (dream.cupolaId !== board.cupolaId || dream.boardIds.includes(board.id)) continue;
            await add.mutateAsync({ id: board.id, input: { kind: 'dream', dreamId: dream.id } });
            placed += 1;
          }
        }
        toast({
          tone: 'success',
          title: t('dreams.library.putOnBoardDone', { count: placed }),
        });
        setSelected([]);
        onOpenChange(false);
      } catch (error) {
        notifyError(error, t('dreams.library.putOnBoardFailed'));
      }
    })();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>{t('dreams.library.putOnBoardTitle')}</DialogTitle>
          <DialogDescription>{t('dreams.library.putOnBoardDescription')}</DialogDescription>
        </DialogHeader>
        {options.length === 0 ? (
          <p className="text-sm text-ink-3">{t('dreams.library.putOnBoardEmpty')}</p>
        ) : (
          <ul className="grid gap-2">
            {options.map((board) => (
              <li key={board.id} className="flex items-center gap-2">
                <Checkbox
                  id={`put-on-${board.id}`}
                  checked={selected.includes(board.id)}
                  onCheckedChange={(checked) => {
                    toggle(board.id, checked === true);
                  }}
                />
                <label htmlFor={`put-on-${board.id}`} className="text-sm text-ink">
                  <bdi>{board.name}</bdi>
                </label>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button
            variant="secondary"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button disabled={selected.length === 0} loading={add.isPending} onClick={submit}>
            {t('dreams.library.putOnBoardSave')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CopyDreamDialog({
  dream,
  open,
  onOpenChange,
}: {
  readonly dream: Dream;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const cupolas = useCupolas();
  const copy = useCopyDream();
  const notifyError = useErrorToast();
  const { toast } = useToast();
  const [cupolaId, setCupolaId] = useState('');
  const editable = (cupolas.data?.items ?? []).filter(
    (cupola) => !cupola.isPersonal && (cupola.role === 'owner' || cupola.role === 'editor'),
  );

  const submit = () => {
    copy.mutate(
      { id: dream.id, cupolaId: cupolaId === '' ? null : cupolaId },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('dreams.copy.done') });
          onOpenChange(false);
        },
        onError: (error) => {
          notifyError(error, t('dreams.copy.failed'));
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>{t('dreams.copy.title')}</DialogTitle>
          <DialogDescription>{t('dreams.copy.description')}</DialogDescription>
        </DialogHeader>
        <Field label={t('dreams.copy.scope')}>
          <Select
            value={cupolaId}
            onChange={(event) => {
              setCupolaId(event.target.value);
            }}
          >
            <option value="">{t('dreams.copy.personal')}</option>
            {editable.map((cupola) => (
              <option key={cupola.id} value={cupola.id}>
                {cupola.name}
              </option>
            ))}
          </Select>
        </Field>
        {editable.length === 0 ? (
          <p className="text-sm text-ink-3">{t('dreams.copy.empty')}</p>
        ) : null}
        <DialogFooter>
          <Button
            variant="secondary"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button loading={copy.isPending} onClick={submit}>
            {t('dreams.copy.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DreamDetailPage() {
  const t = useT();
  const { dreamId = '' } = useParams();
  const navigate = useNavigate();
  const dream = useDream(dreamId);
  const tags = useTags();
  const areas = useLifeAreas();
  const unlink = useUnlinkDream();
  const dismiss = useDismissDreamSuggestion();
  const unrealize = useUnrealizeDream();
  const update = useUpdateDream();
  const templates = useNoteTemplates();
  const createPage = useCreatePage();
  const notifyError = useErrorToast();
  const { toast } = useToast();
  const [editOpen, setEditOpen] = useState(false);
  const [transformOpen, setTransformOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [realizeOpen, setRealizeOpen] = useState(false);
  const [putOpen, setPutOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [imageOpen, setImageOpen] = useState(false);
  const setImage = useSetDreamImage();

  useNewDreamShortcut(
    () => {
      setNewOpen(true);
    },
    !newOpen &&
      !editOpen &&
      !transformOpen &&
      !linkOpen &&
      !realizeOpen &&
      !putOpen &&
      !copyOpen &&
      !deleteOpen,
  );

  useDocumentTitle(dream.data?.title ?? t('dreams.library.title'));

  if (dream.isPending) {
    return (
      <div data-area="dreams" className="grid gap-4">
        <LoadingRows label={t('dreams.detail.loading')} rows={4} />
      </div>
    );
  }

  if (dream.isError) {
    return (
      <div data-area="dreams" className="grid gap-4">
        <LoadError
          title={t('dreams.detail.errorTitle')}
          error={dream.error}
          onRetry={() => {
            void dream.refetch();
          }}
        />
        <p>
          <Link to="/sonhos/todos">{t('dreams.detail.backToLibrary')}</Link>
        </p>
      </div>
    );
  }

  const data = dream.data;
  const suggestion = data.realizedSuggestion;
  const areaName =
    data.lifeAreaId === null
      ? null
      : ((areas.data?.items ?? []).find((area) => area.id === data.lifeAreaId)?.name ?? null);

  return (
    <div data-area="dreams" className="grid grid-cols-1 gap-6">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Link to="/sonhos/todos" className="text-ink-2 underline-offset-4 hover:underline">
          {t('dreams.detail.back')}
        </Link>
        <span aria-hidden="true" className="text-ink-3">
          /
        </span>
        <Link to="/sonhos/quadros" className="text-ink-2 underline-offset-4 hover:underline">
          {t('dreams.nav.boards')}
        </Link>
      </div>

      <article className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.06fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 content-start gap-2">
          {dreamFileSrc(data.image?.fileId ?? null) === undefined ? null : (
            <img
              src={dreamFileSrc(data.image?.fileId ?? null)}
              alt={t('dreams.detail.imageAlt', { title: data.title })}
              className="w-full rounded-lg border border-line bg-surface-3 object-cover shadow-2"
            />
          )}
          <DreamCreditLine dream={data} />
          <Button
            variant="secondary"
            className="justify-self-start"
            onClick={() => {
              setImageOpen(true);
            }}
          >
            {data.image === null ? t('dreamImage.detail.choose') : t('dreamImage.detail.change')}
          </Button>
        </div>

        <div className="grid min-w-0 content-start gap-4">
          <DreamStatusBadge status={data.status} className="justify-self-start" />
          <h1 className="font-display text-3xl leading-tight font-semibold tracking-snug [overflow-wrap:anywhere] text-ink sm:text-4xl">
            <bdi>{data.title}</bdi>
          </h1>
          {data.phrase === null ? null : (
            <p className="font-display text-xl italic leading-snug text-ink-2 text-pretty">
              <bdi>{data.phrase}</bdi>
            </p>
          )}

          <dl className="grid gap-4 sm:grid-cols-3">
            <div className="grid gap-0.5">
              <dt className="text-xs text-ink-3">{t('dreams.detail.horizon')}</dt>
              <dd className="text-md text-ink">{horizonLabel(data.horizon, t)}</dd>
            </div>
            <div className="grid gap-0.5">
              <dt className="text-xs text-ink-3">{t('dreams.detail.area')}</dt>
              <dd className="text-md text-ink">
                {areaName === null ? t('dreams.form.noArea') : areaName}
              </dd>
            </div>
            <div className="grid gap-0.5">
              <dt className="text-xs text-ink-3">{t('dreams.detail.status')}</dt>
              <dd className="text-md text-ink">{dreamStatusLabel(t, data.status)}</dd>
            </div>
          </dl>

          <div className="grid gap-1">
            <h2 className="text-xs text-ink-3">{t('dreams.detail.tags')}</h2>
            {data.tagIds.length === 0 ? (
              <p className="text-sm text-ink-3">{t('dreams.detail.noTags')}</p>
            ) : (
              <ul className="flex flex-wrap gap-1.5">
                {data.tagIds.map((tagId) => {
                  const tag = (tags.data?.items ?? []).find((item) => item.id === tagId);
                  return (
                    <li key={tagId}>
                      <Badge tone="area" shape="pill">
                        <bdi>{tag?.name ?? tagId}</bdi>
                      </Badge>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            <Button
              iconStart={<Pencil aria-hidden="true" />}
              className="max-sm:min-h-11"
              onClick={() => {
                setEditOpen(true);
              }}
            >
              {t('dreams.detail.edit')}
            </Button>
            <Button
              variant="secondary"
              className="max-sm:min-h-11"
              onClick={() => {
                setTransformOpen(true);
              }}
            >
              {t('dreams.detail.transform')}
            </Button>
            <Button
              variant="secondary"
              className="max-sm:min-h-11"
              onClick={() => {
                setLinkOpen(true);
              }}
            >
              {t('dreams.detail.link')}
            </Button>
            <Button
              variant="secondary"
              className="max-sm:min-h-11"
              disabled={data.status === 'realized'}
              onClick={() => {
                setRealizeOpen(true);
              }}
            >
              {t('dreams.detail.realize')}
            </Button>
            <Button
              variant="secondary"
              className="max-sm:min-h-11"
              onClick={() => {
                setPutOpen(true);
              }}
            >
              {t('dreams.detail.putOnBoard')}
            </Button>
            <Button
              variant="secondary"
              className="max-sm:min-h-11"
              onClick={() => {
                setCopyOpen(true);
              }}
            >
              {t('dreams.detail.copyTo')}
            </Button>
            <Button
              variant="ghost"
              className="max-sm:min-h-11"
              onClick={() => {
                setDeleteOpen(true);
              }}
            >
              {t('dreams.detail.remove')}
            </Button>
          </div>
        </div>
      </article>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.06fr)_minmax(0,1fr)]">
        <section aria-label={t('dreams.detail.path')} className="grid content-start gap-3">
          <div className="flex flex-wrap items-baseline gap-2">
            <h2 className="font-display text-xl font-medium text-ink">{t('dreams.detail.path')}</h2>
            <p className="text-sm text-ink-3">
              {t('dreams.detail.pathCount', { count: data.progress.length })}
            </p>
          </div>

          {data.progress.length === 0 ? (
            <p className="text-sm text-ink-3">{t('dreams.detail.pathEmpty')}</p>
          ) : (
            <ul className="grid gap-2">
              {data.progress.map((item) => (
                <li
                  key={item.linkId}
                  className="grid gap-2 rounded-md border border-line bg-surface p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center"
                >
                  <span className="text-xs font-medium text-ink-3">
                    {t(TARGET_LABEL_KEY[item.targetType])}
                  </span>
                  <div className="grid min-w-0 gap-1">
                    <p className="font-medium text-ink">
                      <bdi>{item.title}</bdi>
                    </p>
                    <DreamProgress progress={item} />
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      unlink.mutate(
                        { id: data.id, linkId: item.linkId },
                        {
                          onSuccess: () => {
                            toast({ tone: 'neutral', title: t('dreams.detail.unlinked') });
                          },
                          onError: (error) => {
                            notifyError(error, t('dreams.detail.unlinkFailed'));
                          },
                        },
                      );
                    }}
                  >
                    {t('dreams.detail.unlink')}
                  </Button>
                </li>
              ))}
            </ul>
          )}

          {suggestion === null ? null : (
            <div
              role="region"
              aria-label={t('dreams.detail.suggestionRegion')}
              className="flex flex-wrap items-center gap-3 rounded-md border border-area-soft bg-area-soft/60 p-3"
            >
              <Sparkles aria-hidden="true" className="size-5 text-area-deep" />
              <p className="min-w-0 flex-1 text-sm text-ink">
                {t('dreams.detail.suggestion', { title: suggestion.title })}
              </p>
              <Button
                size="sm"
                onClick={() => {
                  setRealizeOpen(true);
                }}
              >
                {t('dreams.detail.suggestionAccept')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  const link = data.progress.find(
                    (item) =>
                      item.targetType === suggestion.targetType &&
                      item.targetId === suggestion.targetId,
                  );
                  if (link === undefined) return;
                  dismiss.mutate(
                    { id: data.id, linkId: link.linkId },
                    {
                      onSuccess: () => {
                        toast({ tone: 'neutral', title: t('dreams.detail.suggestionDismissed') });
                      },
                      onError: (error) => {
                        notifyError(error, t('dreams.detail.suggestionDismissFailed'));
                      },
                    },
                  );
                }}
              >
                {t('dreams.detail.suggestionDismiss')}
              </Button>
            </div>
          )}
        </section>

        <div className="grid content-start gap-6">
          <section aria-label={t('dreams.detail.boards')} className="grid gap-2">
            <h2 className="font-display text-xl font-medium text-ink">
              {t('dreams.detail.boards')}
            </h2>
            {data.boards.length === 0 ? (
              <p className="text-sm text-ink-3">{t('dreams.detail.noBoards')}</p>
            ) : (
              <ul className="grid grid-cols-1 gap-1.5">
                {data.boards.map((board) => (
                  <li key={board.id} className="flex flex-wrap items-center gap-2">
                    <Link
                      to={`/sonhos/quadros/${board.id}`}
                      className="text-sm text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
                    >
                      <bdi>{board.name}</bdi>
                    </Link>
                    {board.isMain ? (
                      <Badge tone="area" shape="pill">
                        {t('dreams.detail.boardMain')}
                      </Badge>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label={t('dreams.detail.note')} className="grid gap-2">
            <h2 className="font-display text-xl font-medium text-ink">{t('dreams.detail.note')}</h2>
            {data.page === null ? (
              <>
                <p className="text-sm text-ink-3">{t('dreams.detail.noNote')}</p>
                <Button
                  size="sm"
                  variant="secondary"
                  className="justify-self-start"
                  loading={createPage.isPending || update.isPending}
                  onClick={() => {
                    const template = (templates.data?.items ?? []).find(
                      (item) => item.name === 'Sonho',
                    );
                    createPage.mutate(
                      {
                        title: data.title,
                        ...(template === undefined ? {} : { templateRef: template.ref }),
                      },
                      {
                        onSuccess: (page) => {
                          update.mutate(
                            {
                              id: data.id,
                              input: { baseRevision: data.revision, pageId: page.id },
                            },
                            {
                              onSuccess: () => {
                                toast({ tone: 'success', title: t('dreams.detail.noteCreated') });
                              },
                              onError: (error) => {
                                notifyError(error, t('dreams.detail.noteCreateFailed'));
                              },
                            },
                          );
                        },
                        onError: (error) => {
                          notifyError(error, t('dreams.detail.noteCreateFailed'));
                        },
                      },
                    );
                  }}
                >
                  {t('dreams.detail.createNote')}
                </Button>
              </>
            ) : (
              <>
                <Link
                  to={`/anotacoes/${data.page.id}`}
                  className="text-sm text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
                >
                  <bdi>{data.page.title}</bdi>
                </Link>
                <Button
                  size="sm"
                  variant="ghost"
                  className="justify-self-start"
                  loading={update.isPending}
                  onClick={() => {
                    update.mutate(
                      {
                        id: data.id,
                        input: { baseRevision: data.revision, pageId: null },
                      },
                      {
                        onSuccess: () => {
                          toast({ tone: 'neutral', title: t('dreams.detail.noteUnlinked') });
                        },
                        onError: (error) => {
                          notifyError(error, t('dreams.detail.noteUnlinkFailed'));
                        },
                      },
                    );
                  }}
                >
                  {t('dreams.detail.unlinkNote')}
                </Button>
              </>
            )}
          </section>

          {data.realized === null ? null : (
            <section aria-label={t('dreams.detail.realized')} className="grid gap-2">
              <h2 className="font-display text-xl font-medium text-ink">
                {t('dreams.detail.realized')}
              </h2>
              <p className="text-sm text-ink-2">
                {t('dreams.detail.realizedDay')}: <bdi>{formatDreamDayLong(data.realized.day)}</bdi>
              </p>
              {data.realized.note === null ? null : (
                <p className="text-sm text-ink-2">
                  <bdi>{data.realized.note}</bdi>
                </p>
              )}
              {data.realized.photo === null ? null : (
                <img
                  src={dreamFileSrc(data.realized.photo.fileId)}
                  alt={t('dreams.detail.realized')}
                  className="w-full rounded-md border border-line object-cover"
                />
              )}
              <Button
                size="sm"
                variant="secondary"
                className="justify-self-start"
                loading={unrealize.isPending}
                onClick={() => {
                  unrealize.mutate(data.id, {
                    onSuccess: () => {
                      toast({
                        tone: 'success',
                        title: t('dreams.detail.unrealized'),
                        description: data.title,
                        action: {
                          label: t('dreams.realized.undo'),
                          altText: t('dreams.realized.undoAlt', { title: data.title }),
                          onClick: () => {
                            void (async () => {
                              try {
                                const restored = await undoLatestActivity(
                                  ['dream_unrealize'],
                                  data.id,
                                );
                                if (!restored) {
                                  toast({
                                    tone: 'danger',
                                    title: t('dreams.realized.undoFailed'),
                                  });
                                  return;
                                }
                                toast({ tone: 'success', title: t('dreams.realized.undone') });
                              } catch (error) {
                                notifyError(error, t('dreams.realized.undoFailed'));
                              }
                            })();
                          },
                        },
                      });
                    },
                    onError: (error) => {
                      notifyError(error, t('dreams.detail.unrealizeFailed'));
                    },
                  });
                }}
              >
                {t('dreams.detail.unrealize')}
              </Button>
            </section>
          )}
        </div>
      </div>

      <DreamForm open={editOpen} onOpenChange={setEditOpen} dreamId={data.id} />
      <DreamForm open={newOpen} onOpenChange={setNewOpen} />
      <TransformDialog open={transformOpen} onOpenChange={setTransformOpen} dreamId={data.id} />
      <LinkDialog open={linkOpen} onOpenChange={setLinkOpen} dreamId={data.id} />
      <RealizeDreamDialog open={realizeOpen} onOpenChange={setRealizeOpen} dream={data} />
      <ImagePicker
        open={imageOpen}
        onOpenChange={setImageOpen}
        scope={data.cupolaId}
        onPicked={(pair) => {
          setImage.mutate(
            {
              id: data.id,
              input: {
                upload: {
                  fileId: pair.fileId,
                  thumbFileId: pair.thumbFileId,
                  source: pair.source,
                  ...(pair.credit === null ? {} : { credit: pair.credit }),
                },
              },
            },
            {
              onSuccess: () => {
                toast({ tone: 'success', title: t('dreamImage.detail.changed') });
              },
              onError: (error) => {
                notifyError(error, t('dreamImage.detail.changeFailed'));
              },
            },
          );
        }}
      />
      <PutOnBoardDialog dreams={[data]} open={putOpen} onOpenChange={setPutOpen} />
      <CopyDreamDialog dream={data} open={copyOpen} onOpenChange={setCopyOpen} />
      <DeleteDreamDialog
        dream={data}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onDeleted={() => {
          void navigate('/sonhos/todos');
        }}
      />
    </div>
  );
}
