export const DEMO_NOTICE_TEXT =
  'Demonstração com dados inventados. Nada é salvo: ao recarregar, tudo volta ao início.';

export function DemoNotice() {
  return (
    <aside
      role="region"
      aria-label="Aviso de demonstração"
      className="sticky top-0 z-40 flex h-14 shrink-0 items-center border-b border-line bg-surface px-3 text-[11px] leading-tight text-ink-2 shadow-2 sm:px-4 sm:text-sm"
    >
      {DEMO_NOTICE_TEXT}
    </aside>
  );
}
