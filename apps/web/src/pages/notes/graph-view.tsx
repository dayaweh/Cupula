import type { PageGraphEdge, PageGraphNode } from '@cupula/contracts';
import { t as translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CardTitle,
  EmptyState,
  Field,
  Input,
  Select,
} from '@cupula/ui';
import { Link2, Waypoints, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useTags } from '../../api/hooks.ts';
import { useLinkTargets, usePageGraph } from '../../api/notes-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { placeGraphLabels } from './graph-labels.ts';
import { NotesShell } from './notes-shell.tsx';
import { isolateDirection } from './text-isolation.ts';

/**
 * Grafo de links (contrato da fase 1, seções 2.15, 7.2 e 9.5/E4).
 *
 * O desenho é um SVG próprio, com layout de força simples calculado uma vez por consulta;
 * as cores vêm só dos tokens da área. O desenho é decorativo: a lista de páginas abaixo é o
 * caminho acessível por teclado (e para leitor de tela), além de mostrar o que o filtro pegou.
 * O servidor limita em 500 nós e a tela avisa quando a resposta veio truncada.
 */

const WIDTH = 800;
const HEIGHT = 520;
const MARGIN = 36;
const MAX_NODES = 500;
/** Piso do recorte do desenho: com poucos nós, o conteúdo vira o tamanho do SVG. */
const MIN_VIEW_WIDTH = 320;
const MIN_VIEW_HEIGHT = 220;
/** Folga entre o nó (com o rótulo) e a borda do `viewBox`. */
const VIEW_PADDING = 12;

/** Raio mínimo por quantidade: dois nós não podem virar dois pontos no meio do painel. */
function nodeRadius(count: number): number {
  if (count <= 4) return 22;
  if (count <= 12) return 18;
  if (count <= 40) return 13;
  return 9;
}

function labelFontSize(count: number): number {
  if (count <= 8) return 14;
  if (count <= 30) return 12;
  return 10;
}

function labelMaxChars(count: number): number {
  if (count <= 8) return 28;
  if (count <= 30) return 20;
  return 14;
}

interface DiagramBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * `viewBox` justo ao conteúdo (QA-1-12): antes o desenho tinha 800×520 fixos e, com dois nós,
 * os círculos ficavam minúsculos no meio do painel. O retângulo acompanha os nós e os rótulos,
 * com um piso para o desenho não colapsar num nó só.
 */
function diagramBox(
  nodes: readonly PlacedNode[],
  radius: number,
  fontSize: number,
  maxChars: number,
): DiagramBox {
  if (nodes.length === 0) {
    return { x: 0, y: 0, width: WIDTH, height: HEIGHT };
  }

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const node of nodes) {
    const halfLabel = Math.max(
      radius,
      (Math.min(node.title.length, maxChars) * fontSize * 0.6) / 2,
    );
    minX = Math.min(minX, node.x - halfLabel);
    maxX = Math.max(maxX, node.x + halfLabel);
    minY = Math.min(minY, node.y - radius);
    maxY = Math.max(maxY, node.y + radius + fontSize + 4);
  }

  minX -= VIEW_PADDING;
  maxX += VIEW_PADDING;
  minY -= VIEW_PADDING;
  maxY += VIEW_PADDING;

  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const width = Math.max(MIN_VIEW_WIDTH, maxX - minX);
  const height = Math.max(MIN_VIEW_HEIGHT, maxY - minY);

  return { x: centerX - width / 2, y: centerY - height / 2, width, height };
}

interface PlacedNode {
  readonly id: string;
  readonly title: string;
  readonly icon: string | null;
  readonly x: number;
  readonly y: number;
}

function titleOf(node: PageGraphNode): string {
  return node.title.trim() || translate('notes.tree.untitled');
}

function normalized(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
}

/**
 * Fruchterman–Reingold simples: repulsão entre todos os pares e atração pelas arestas.
 * Roda uma vez por grafo (nada de animação contínua) e esfria até parar.
 */
function layoutGraph(
  nodes: readonly PageGraphNode[],
  edges: readonly PageGraphEdge[],
): PlacedNode[] {
  const count = nodes.length;
  if (count === 0) return [];
  if (count === 1) {
    const only = nodes[0];
    return only === undefined
      ? []
      : [{ id: only.id, title: titleOf(only), icon: only.icon, x: WIDTH / 2, y: HEIGHT / 2 }];
  }

  const positions = nodes.map((_, index) => {
    const angle = (2 * Math.PI * index) / count;
    // Com poucos nós o anel precisa ser largo o bastante para o desenho não nascer colado.
    const radius = Math.min(WIDTH, HEIGHT) * (count <= 4 ? 0.28 : 0.36);
    return {
      x: WIDTH / 2 + Math.cos(angle) * radius,
      y: HEIGHT / 2 + Math.sin(angle) * radius,
    };
  });
  const indexOf = new Map(nodes.map((node, index) => [node.id, index]));
  const k = Math.sqrt((WIDTH * HEIGHT) / count) * 0.75;
  const iterations = count > 200 ? 120 : 300;
  let temperature = WIDTH / 8;

  for (let step = 0; step < iterations && temperature > 0.3; step += 1) {
    const displacement = positions.map(() => ({ x: 0, y: 0 }));

    for (let i = 0; i < count; i += 1) {
      const a = positions[i];
      const da = displacement[i];
      if (!a || !da) continue;
      for (let j = i + 1; j < count; j += 1) {
        const b = positions[j];
        const db = displacement[j];
        if (!b || !db) continue;
        let dx = a.x - b.x;
        let dy = a.y - b.y;
        if (dx === 0 && dy === 0) {
          dx = 0.01 * (i + 1);
          dy = 0.01 * (j + 1);
        }
        const distance = Math.max(0.01, Math.hypot(dx, dy));
        const force = (k * k) / (distance * distance);
        const fx = (dx / distance) * force;
        const fy = (dy / distance) * force;
        da.x += fx;
        da.y += fy;
        db.x -= fx;
        db.y -= fy;
      }
    }

    for (const edge of edges) {
      const aIndex = indexOf.get(edge.sourceId);
      const bIndex = indexOf.get(edge.targetId);
      if (aIndex === undefined || bIndex === undefined) continue;
      const a = positions[aIndex];
      const b = positions[bIndex];
      const da = displacement[aIndex];
      const db = displacement[bIndex];
      if (!a || !b || !da || !db) continue;
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const distance = Math.max(0.01, Math.hypot(dx, dy));
      const force = (distance * distance) / k;
      const fx = (dx / distance) * force;
      const fy = (dy / distance) * force;
      da.x -= fx;
      da.y -= fy;
      db.x += fx;
      db.y += fy;
    }

    for (const [index, position] of positions.entries()) {
      const move = displacement[index];
      if (!move) continue;
      const distance = Math.hypot(move.x, move.y);
      if (distance === 0) continue;
      const stepSize = Math.min(distance, temperature);
      position.x = Math.min(
        WIDTH - MARGIN,
        Math.max(MARGIN, position.x + (move.x / distance) * stepSize),
      );
      position.y = Math.min(
        HEIGHT - MARGIN,
        Math.max(MARGIN, position.y + (move.y / distance) * stepSize),
      );
    }

    temperature *= 0.97;
  }

  return nodes.map((node, index) => {
    const position = positions[index] ?? { x: WIDTH / 2, y: HEIGHT / 2 };
    return {
      id: node.id,
      title: titleOf(node),
      icon: node.icon,
      x: position.x,
      y: position.y,
    };
  });
}

export function NotesGraphPage() {
  const t = useT();
  useDocumentTitle(t('notes.graph.title'));
  const [term, setTerm] = useState('');
  const [selectedPage, setSelectedPage] = useState<{ id: string; title: string } | null>(null);
  const [tagId, setTagId] = useState('');

  const tags = useTags();
  const targets = useLinkTargets(term);
  const query = {
    depth: 1,
    ...(selectedPage ? { pageId: selectedPage.id } : {}),
    ...(tagId.length > 0 ? { tagId } : {}),
  };
  const graph = usePageGraph(query);

  const text = normalized(term);
  const allNodes = useMemo(() => graph.data?.nodes ?? [], [graph.data]);
  const visibleNodes = useMemo(() => {
    const selected = allNodes.slice(0, MAX_NODES);
    if (text.length === 0 || selectedPage !== null) return selected;
    return selected.filter((node) => normalized(titleOf(node)).includes(text));
  }, [allNodes, selectedPage, text]);
  const visibleIds = useMemo(() => new Set(visibleNodes.map((node) => node.id)), [visibleNodes]);
  const visibleEdges = useMemo(
    () =>
      (graph.data?.edges ?? []).filter(
        (edge) => visibleIds.has(edge.sourceId) && visibleIds.has(edge.targetId),
      ),
    [graph.data, visibleIds],
  );
  const placed = useMemo(
    () => layoutGraph(visibleNodes, visibleEdges),
    [visibleEdges, visibleNodes],
  );
  const byId = useMemo(() => new Map(placed.map((node) => [node.id, node])), [placed]);
  const radius = nodeRadius(placed.length);
  const fontSize = labelFontSize(placed.length);
  const maxLabel = labelMaxChars(placed.length);
  const box = diagramBox(placed, radius, fontSize, maxLabel);
  // QA-1-16: com o `viewBox` justo ao conteúdo, os rótulos passaram a se sobrepor. A posição de
  // cada um é decidida sem sobreposição; quem não cabe fica só no `<title>` e na lista abaixo.
  const labels = useMemo(
    () => placeGraphLabels(placed, { radius, fontSize, maxChars: maxLabel }),
    [placed, radius, fontSize, maxLabel],
  );
  const labelById = useMemo(() => new Map(labels.map((label) => [label.id, label])), [labels]);
  const diagramLabel = t('notes.graph.diagram', {
    pages: t('notes.graph.diagramPages', { count: placed.length }),
    links: t('notes.graph.diagramLinks', { count: visibleEdges.length }),
  });

  const filtered = selectedPage !== null || tagId.length > 0 || text.length > 0;
  const truncated =
    graph.data !== undefined && (graph.data.truncated || graph.data.nodes.length > MAX_NODES);
  const currentTag = tags.data?.items.find((tag) => tag.id === tagId);

  const clearFilters = () => {
    setTerm('');
    setSelectedPage(null);
    setTagId('');
  };

  return (
    <NotesShell>
      <div className="grid min-w-0 gap-6 max-lg:[&_a]:min-h-12 max-lg:[&_button]:min-h-12 max-lg:[&_input]:h-12 max-lg:[&_select]:h-12">
        <header className="flex flex-wrap items-start gap-x-6 gap-y-4">
          <div className="flex min-w-0 flex-1 basis-80 items-start gap-4">
            <span className="inline-grid size-12 shrink-0 place-items-center rounded-lg bg-area-soft text-area-deep">
              <Waypoints aria-hidden="true" className="size-6" />
            </span>
            <div className="grid min-w-0 gap-1.5">
              <h1 className="font-display text-3xl tracking-snug text-balance text-ink sm:text-4xl">
                {t('notes.graph.title')}
              </h1>
              <p className="max-w-[60ch] text-base text-pretty text-ink-2">
                {t('notes.graph.description')}
              </p>
            </div>
          </div>
        </header>

        <Card padding="lg" role="region" aria-label={t('notes.graph.filters')}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Field label={t('notes.graph.pageFilter')} help={t('notes.graph.pageHint')}>
                <Input
                  value={term}
                  placeholder={t('notes.graph.pagePlaceholder')}
                  onChange={(event) => {
                    setTerm(event.target.value);
                    setSelectedPage(null);
                  }}
                />
              </Field>
              {term.trim().length > 0 ? (
                <div
                  role="region"
                  aria-label={t('notes.graph.resultsLabel')}
                  className="grid max-h-40 gap-0.5 overflow-y-auto rounded-md border border-line bg-surface p-1"
                >
                  {targets.isPending ? (
                    <p className="px-2 py-1 text-sm text-ink-3">{t('common.loading')}</p>
                  ) : (targets.data?.items ?? []).length === 0 ? (
                    <p className="px-2 py-1 text-sm text-ink-3">{t('notes.graph.noResults')}</p>
                  ) : (
                    (targets.data?.items ?? []).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setSelectedPage({
                            id: item.id,
                            title: item.title.trim() || t('notes.tree.untitled'),
                          });
                          setTerm('');
                          setTagId('');
                        }}
                        className="flex min-h-8 items-center gap-2 rounded-sm px-2 text-left text-md text-ink hover:bg-surface-3"
                      >
                        <Link2 aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                        <span className="min-w-0 truncate">
                          <bdi>{item.title.trim() || t('notes.tree.untitled')}</bdi>
                        </span>
                      </button>
                    ))
                  )}
                </div>
              ) : null}
            </div>

            <div className="grid content-start gap-2">
              <Field label={t('notes.graph.tagFilter')}>
                <Select
                  value={tagId}
                  onChange={(event) => {
                    setTagId(event.target.value);
                    setSelectedPage(null);
                    setTerm('');
                  }}
                >
                  <option value="">{t('notes.graph.allTags')}</option>
                  {(tags.data?.items ?? []).map((tag) => (
                    <option key={tag.id} value={tag.id}>
                      {isolateDirection(tag.name)}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="flex flex-wrap items-center gap-2">
                {selectedPage ? (
                  <Badge tone="area">
                    <bdi>{t('notes.graph.currentPage', { title: selectedPage.title })}</bdi>
                  </Badge>
                ) : null}
                {tagId.length > 0 && currentTag ? (
                  <Badge tone="area">
                    {t('notes.graph.currentTag', { name: currentTag.name })}
                  </Badge>
                ) : null}
                {filtered ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    iconStart={<X aria-hidden="true" />}
                    onClick={clearFilters}
                  >
                    {t('notes.graph.clear')}
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        </Card>

        {graph.isPending ? (
          <LoadingRows label={t('notes.graph.loading')} rows={5} />
        ) : graph.isError ? (
          <LoadError
            title={t('notes.graph.errorTitle')}
            error={graph.error}
            onRetry={() => {
              void graph.refetch();
            }}
          />
        ) : visibleNodes.length === 0 ? (
          <EmptyState
            size="lg"
            title={filtered ? t('notes.graph.filteredEmptyTitle') : t('notes.graph.emptyTitle')}
            description={
              filtered
                ? t('notes.graph.filteredEmptyDescription')
                : t('notes.graph.emptyDescription')
            }
          />
        ) : (
          <>
            {truncated ? (
              <p
                role="status"
                className="rounded-md border border-warning-mid bg-warning-soft px-3 py-2 text-sm text-warning-ink"
              >
                {t('notes.graph.truncated')}
              </p>
            ) : null}

            <div className="min-w-0 max-w-full overflow-x-auto rounded-lg border border-line bg-surface-2 p-2">
              <svg
                viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
                role="img"
                aria-label={diagramLabel}
                className="h-auto w-full"
              >
                <g aria-hidden="true">
                  {visibleEdges.map((edge, index) => {
                    const source = byId.get(edge.sourceId);
                    const target = byId.get(edge.targetId);
                    if (!source || !target) return null;
                    return (
                      <line
                        key={`${edge.sourceId}-${edge.targetId}-${index}`}
                        x1={source.x}
                        y1={source.y}
                        x2={target.x}
                        y2={target.y}
                        className="stroke-line-strong"
                        strokeWidth={1.2}
                      />
                    );
                  })}
                  {placed.map((node) => {
                    const label = labelById.get(node.id);
                    return (
                      <g key={node.id}>
                        <title>{node.title}</title>
                        <circle
                          cx={node.x}
                          cy={node.y}
                          r={radius}
                          className="fill-area-soft stroke-area-deep"
                          strokeWidth={2}
                        />
                        {placed.length <= 80 && label !== undefined && label.visible ? (
                          <text
                            x={label.x}
                            y={label.y}
                            textAnchor="middle"
                            className="fill-ink-2"
                            fontSize={fontSize}
                          >
                            {isolateDirection(label.text)}
                          </text>
                        ) : null}
                      </g>
                    );
                  })}
                </g>
              </svg>
            </div>

            <Card
              padding="lg"
              role="region"
              aria-label={t('notes.graph.listLabel')}
              className="min-w-0"
            >
              <CardHeader>
                <span className="grid size-8 shrink-0 place-items-center rounded-md bg-area-soft text-area-deep">
                  <Link2 aria-hidden="true" className="size-4" />
                </span>
                <CardTitle>{t('notes.graph.listLabel')}</CardTitle>
              </CardHeader>
              <p className="mb-3 text-sm text-ink-3">{t('notes.graph.listHint')}</p>
              <ul className="grid min-w-0 gap-1 sm:grid-cols-2">
                {[...placed]
                  .sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'))
                  .map((node) => (
                    <li key={node.id} className="min-w-0">
                      <Link
                        to={`/anotacoes/${node.id}`}
                        className="flex min-h-8 min-w-0 items-center gap-2 rounded-sm px-1.5 text-md text-ink hover:bg-surface-3"
                      >
                        <span aria-hidden="true" className="w-4 shrink-0 text-center text-sm">
                          <bdi>{node.icon ?? '•'}</bdi>
                        </span>
                        <span className="min-w-0 truncate">
                          <bdi>{node.title}</bdi>
                        </span>
                      </Link>
                    </li>
                  ))}
              </ul>
            </Card>
          </>
        )}
      </div>
    </NotesShell>
  );
}
