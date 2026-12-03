import type { Page } from '@playwright/test';

export interface LayoutProblem {
  readonly motivo: string;
  readonly pixels: number;
  readonly seletor: string;
}

const TOLERANCIA_PX = 1;

export async function layoutProblems(page: Page): Promise<LayoutProblem[]> {
  return page.evaluate((tolerancia) => {
    const problemas: { motivo: string; pixels: number; seletor: string }[] = [];

    function caminho(elemento: Element): string {
      const partes: string[] = [];
      let atual: Element | null = elemento;
      let profundidade = 0;
      while (atual !== null && profundidade < 3) {
        let parte = atual.tagName.toLowerCase();
        if (atual.id !== '') parte += `#${atual.id}`;
        const classe = typeof atual.className === 'string' ? atual.className.trim() : '';
        if (classe !== '') {
          const nomes = classe.split(/\s+/u).slice(0, 2).join('.');
          if (nomes !== '') parte += `.${nomes}`;
        }
        partes.unshift(parte);
        atual = atual.parentElement;
        profundidade += 1;
      }
      return partes.join(' > ');
    }

    function escondidoParaLeitor(elemento: Element): boolean {
      let atual: Element | null = elemento;
      while (atual !== null) {
        if (atual.getAttribute('aria-hidden') === 'true') return true;
        const classe = typeof atual.className === 'string' ? atual.className : '';
        if (/(^|\s)sr-only(\s|$)/u.test(classe)) return true;
        const estilo = getComputedStyle(atual);
        if (estilo.clipPath !== 'none' && estilo.clipPath !== '') return true;
        if (estilo.position === 'absolute' && estilo.width === '1px' && estilo.height === '1px') {
          return true;
        }
        atual = atual.parentElement;
      }
      return false;
    }

    function foraDoEscopo(elemento: Element): boolean {
      let atual: Element | null = elemento;
      while (atual !== null) {
        const etiqueta = atual.tagName.toLowerCase();
        if (etiqueta === 'svg' || etiqueta === 'canvas') return true;
        if (getComputedStyle(atual).position === 'fixed') return true;
        atual = atual.parentElement;
      }
      return false;
    }

    function cortaOuRola(elemento: Element): boolean {
      const overflowX = getComputedStyle(elemento).overflowX;
      return (
        overflowX === 'auto' ||
        overflowX === 'scroll' ||
        overflowX === 'hidden' ||
        overflowX === 'clip'
      );
    }

    function rolaNaHorizontal(elemento: Element): boolean {
      const overflowX = getComputedStyle(elemento).overflowX;
      return overflowX === 'auto' || overflowX === 'scroll';
    }

    function visivel(elemento: Element): boolean {
      const estilo = getComputedStyle(elemento);
      if (estilo.display === 'none' || estilo.visibility === 'hidden') return false;
      if (Number(estilo.opacity) === 0) return false;
      return elemento.getClientRects().length > 0;
    }

    const raiz = document.documentElement;
    const rolagem = raiz.scrollWidth - raiz.clientWidth;
    if (rolagem > tolerancia) {
      problemas.push({
        motivo: 'a página rola na horizontal',
        pixels: rolagem,
        seletor: 'html',
      });
    }

    const vistos = new Set<string>();

    function registrar(motivo: string, pixels: number, elemento: Element): void {
      const seletor = caminho(elemento);
      if (vistos.has(`${motivo}|${seletor}`)) return;
      vistos.add(`${motivo}|${seletor}`);
      problemas.push({ motivo, pixels: Math.round(pixels), seletor });
    }

    function verificarContraPai(elemento: Element): void {
      const pai = elemento.parentElement;
      if (pai === null) return;
      const caixa = elemento.getBoundingClientRect();
      if (caixa.width === 0 && caixa.height === 0) return;
      if (rolaNaHorizontal(elemento)) {
        const janela = document.documentElement.clientWidth;
        const direitaJanela = caixa.right - janela;
        if (direitaJanela > tolerancia)
          registrar('passa da borda direita da janela', direitaJanela, elemento);
        const esquerdaJanela = -caixa.left;
        if (esquerdaJanela > tolerancia)
          registrar('passa da borda esquerda da janela', esquerdaJanela, elemento);
        return;
      }
      const caixaPai = pai.getBoundingClientRect();
      if (caixaPai.width === 0 || caixaPai.height === 0) return;
      const direita = caixa.right - caixaPai.right;
      if (direita > tolerancia) registrar('passa da borda direita do contêiner', direita, elemento);
      const esquerda = caixaPai.left - caixa.left;
      if (esquerda > tolerancia)
        registrar('passa da borda esquerda do contêiner', esquerda, elemento);
    }

    const percorrer = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const textos: Text[] = [];
    for (let no = percorrer.nextNode(); no !== null; no = percorrer.nextNode()) {
      if (no instanceof Text) textos.push(no);
    }

    for (const elemento of Array.from(document.body.querySelectorAll('*'))) {
      if (!visivel(elemento)) continue;
      if (foraDoEscopo(elemento)) continue;
      if (escondidoParaLeitor(elemento)) continue;
      const pai = elemento.parentElement;
      if (pai === null) continue;
      if (cortaOuRola(pai)) continue;
      verificarContraPai(elemento);
    }

    for (const texto of textos) {
      if (texto.textContent.trim() === '') continue;
      const pai = texto.parentElement;
      if (pai === null) continue;
      if (foraDoEscopo(pai)) continue;
      if (escondidoParaLeitor(pai)) continue;
      if (cortaOuRola(pai)) continue;
      const caixaPai = pai.getBoundingClientRect();
      if (caixaPai.width === 0 || caixaPai.height === 0) continue;
      const alcance = document.createRange();
      alcance.selectNodeContents(texto);
      for (const caixa of Array.from(alcance.getClientRects())) {
        if (caixa.width === 0 && caixa.height === 0) continue;
        const direita = caixa.right - caixaPai.right;
        if (direita > tolerancia)
          registrar('texto passa da borda direita do contêiner', direita, pai);
        const esquerda = caixaPai.left - caixa.left;
        if (esquerda > tolerancia)
          registrar('texto passa da borda esquerda do contêiner', esquerda, pai);
      }
    }

    return problemas;
  }, TOLERANCIA_PX);
}

function descrever(problema: LayoutProblem): string {
  return `- ${problema.motivo} em ${problema.pixels}px: ${problema.seletor}`;
}

export async function expectLayout(page: Page, contexto: string): Promise<void> {
  const problemas = await layoutProblems(page);
  if (problemas.length === 0) return;
  throw new Error(
    `Vazamento de layout em ${contexto} (${String(problemas.length)} achados):\n${problemas
      .map(descrever)
      .join('\n')}`,
  );
}
