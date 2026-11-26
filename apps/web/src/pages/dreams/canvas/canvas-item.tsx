import type { Dream, DreamBoardItem, DreamGeometry } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { useEffect, useState } from 'react';
import { Group, Image as KonvaImage, Rect, Text } from 'react-konva';
import { dreamCardContent, textItemFontSize, textItemFontStyle } from './canvas-card.ts';
import { nodeGeometry, type TransformNode } from './canvas-geometry.ts';
import type { CanvasPalette } from './canvas-colors.ts';
import { dreamFileSrc } from '../dream-format.tsx';
import { useCanvasCardScope } from './canvas-scope.tsx';

const CARD_PADDING = 7;
const CARD_RADIUS = 12;

export interface CanvasItemProps {
  readonly item: DreamBoardItem;
  readonly dream: Dream | null;
  readonly palette: CanvasPalette;
  readonly selected: boolean;
  readonly readOnly: boolean;
  readonly onSelect: (id: string, additive: boolean) => void;
  readonly onOpen: (dreamId: string) => void;
  readonly onCommit: (id: string, geometry: DreamGeometry) => void;
}

function useHtmlImage(src: string | undefined): HTMLImageElement | null {
  const [loaded, setLoaded] = useState<{
    readonly src: string;
    readonly image: HTMLImageElement;
  } | null>(null);
  useEffect(() => {
    if (src === undefined) return;
    let alive = true;
    const next = new window.Image();
    next.onload = () => {
      if (alive) setLoaded({ src, image: next });
    };
    next.src = src;
    return () => {
      alive = false;
      next.onload = null;
    };
  }, [src]);
  return loaded !== null && loaded.src === src ? loaded.image : null;
}

function imageHeight(width: number): number {
  return Math.round(width * 0.75);
}

export function CanvasItem({
  item,
  dream,
  palette,
  selected,
  readOnly,
  onSelect,
  onOpen,
  onCommit,
}: CanvasItemProps) {
  const t = useT();
  const scope = useCanvasCardScope();
  const content = item.kind === 'dream' && dream !== null ? dreamCardContent(dream, t) : null;

  useEffect(() => {
    if (scope === null || dream === null) return;
    if (selected) scope.setSelectedDream(dream);
    return () => {
      if (selected) scope.setSelectedDream(null);
    };
  }, [scope, selected, dream]);

  const thumbSrc = dreamFileSrc(
    item.kind === 'dream'
      ? (dream?.image?.thumbFileId ?? null)
      : item.kind === 'image'
        ? item.image.thumbFileId
        : null,
  );
  const image = useHtmlImage(thumbSrc);
  const cardContent = content;

  const commitFromNode = (node: TransformNode) => {
    onCommit(item.id, nodeGeometry(node, item.z));
  };

  return (
    <Group
      id={item.id}
      x={item.x}
      y={item.y}
      width={item.width}
      height={item.height}
      rotation={item.rotation}
      draggable={!readOnly}
      onClick={(event) => {
        if (!readOnly) onSelect(item.id, event.evt.shiftKey);
      }}
      onDblClick={() => {
        if (item.kind === 'dream') onOpen(item.dreamId);
      }}
      onDragEnd={(event) => {
        commitFromNode(event.target);
      }}
      onTransformEnd={(event) => {
        const node = event.target;
        const geometry = nodeGeometry(node, item.z);
        node.scaleX(1);
        node.scaleY(1);
        onCommit(item.id, geometry);
      }}
    >
      {item.kind === 'dream' && cardContent !== null ? (
        <>
          <Rect
            width={item.width}
            height={item.height}
            fill={palette.surface}
            stroke={palette.line}
            strokeWidth={1}
            cornerRadius={CARD_RADIUS}
            shadowColor={palette.ink}
            shadowOpacity={0.16}
            shadowBlur={10}
            shadowOffsetY={3}
          />
          <Rect
            x={CARD_PADDING}
            y={CARD_PADDING}
            width={item.width - CARD_PADDING * 2}
            height={imageHeight(item.width - CARD_PADDING * 2)}
            fill={palette.areaSoft}
            cornerRadius={7}
          />
          {image === null ? null : (
            <KonvaImage
              image={image}
              x={CARD_PADDING}
              y={CARD_PADDING}
              width={item.width - CARD_PADDING * 2}
              height={imageHeight(item.width - CARD_PADDING * 2)}
              cornerRadius={7}
            />
          )}
          {cardContent.status === null ? null : (
            <Group x={13} y={13} rotation={-2}>
              <Rect
                width={cardContent.status.length * 6 + 16}
                height={22}
                fill={palette.areaSoft}
                cornerRadius={5}
              />
              <Text
                x={8}
                y={5}
                text={cardContent.status}
                fontSize={10.5}
                fontStyle="normal"
                fontFamily={palette.fontSans}
                fill={palette.areaDeep}
              />
            </Group>
          )}
          <Text
            x={CARD_PADDING + 1}
            y={CARD_PADDING + imageHeight(item.width - CARD_PADDING * 2) + 8}
            width={item.width - CARD_PADDING * 2 - 2}
            text={cardContent.title}
            fontFamily={palette.fontDisplay}
            fontSize={15.5}
            fontStyle="normal"
            lineHeight={1.22}
            fill={palette.ink}
            wrap="word"
            ellipsis
          />
          {cardContent.progress === null || cardContent.progressRatio === null ? null : (
            <>
              <Rect
                x={CARD_PADDING + 1}
                y={item.height - 18}
                width={item.width - CARD_PADDING * 2 - 2}
                height={4}
                fill={palette.areaSoft}
                cornerRadius={2}
              />
              <Rect
                x={CARD_PADDING + 1}
                y={item.height - 18}
                width={(item.width - CARD_PADDING * 2 - 2) * cardContent.progressRatio}
                height={4}
                fill={palette.areaMid}
                cornerRadius={2}
              />
              <Text
                x={CARD_PADDING + 1}
                y={item.height - 34}
                text={cardContent.progress}
                fontSize={11}
                fontFamily={palette.fontSans}
                fill={palette.ink2}
              />
            </>
          )}
          {cardContent.suggestion === null ? null : (
            <Group
              x={Math.max(
                13,
                item.width - CARD_PADDING - 2 - cardContent.suggestion.length * 5.6 - 16,
              )}
              y={13}
              onClick={(event) => {
                event.cancelBubble = true;
                onOpen(item.dreamId);
              }}
            >
              <Rect
                width={cardContent.suggestion.length * 5.6 + 16}
                height={22}
                fill={palette.areaSoft}
                cornerRadius={5}
              />
              <Text
                x={8}
                y={5}
                text={cardContent.suggestion}
                fontSize={10.5}
                fontFamily={palette.fontSans}
                fill={palette.areaDeep}
              />
            </Group>
          )}
        </>
      ) : null}

      {item.kind === 'text' ? (
        <Text
          width={item.width}
          text={item.text}
          fontFamily={palette.fontDisplay}
          fontSize={textItemFontSize(item.textStyle, item.width)}
          fontStyle={textItemFontStyle(item.textStyle)}
          lineHeight={item.textStyle === 'title' ? 1.04 : 1.35}
          fill={item.textStyle === 'title' ? palette.ink : palette.ink2}
          wrap="word"
        />
      ) : null}

      {item.kind === 'image' ? (
        <>
          <Rect
            width={item.width}
            height={item.height}
            fill={palette.surface}
            stroke={palette.line}
            strokeWidth={1}
            cornerRadius={9}
            shadowColor={palette.ink}
            shadowOpacity={0.14}
            shadowBlur={8}
            shadowOffsetY={3}
          />
          {image === null ? null : (
            <KonvaImage image={image} width={item.width} height={item.height} cornerRadius={9} />
          )}
        </>
      ) : null}

      {selected && !readOnly ? (
        <Rect
          x={-5}
          y={-5}
          width={item.width + 10}
          height={item.height + 10}
          stroke={palette.areaMid}
          strokeWidth={1.5}
          cornerRadius={14}
          listening={false}
        />
      ) : null}
    </Group>
  );
}
