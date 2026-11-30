import { describe, expect, it } from 'vitest';
import { LIMITS } from '@cupula/contracts';
import { BUILT_IN_QUOTES } from './quotes.ts';

const FRASES_TIRADAS: readonly string[] = [
  'Ao vencedor, as batatas!',
  'Não tive filhos, não transmiti a nenhuma criatura o legado da nossa miséria.',
  'Marcela amou-me durante quinze meses e onze contos de réis.',
  'A vida sem luta é um mar morto no centro do organismo universal.',
  'Não sou nada. Nunca serei nada. Não posso querer ser nada.',
  'Pensar em Deus é desobedecer a Deus.',
  'No mar tanta tormenta, e tanto dano, tantas vezes a morte apercebida!',
  'Eu, filho do carbono e do amoníaco, monstro de escuridão e rutilância.',
  'Vês! Ninguém assistiu ao formidável enterro de tua última quimera.',
  'Eu sou a que no mundo anda perdida, eu sou a que na vida não tem norte.',
  'Senhor Deus dos desgraçados! Dizei-me vós, Senhor Deus!',
  "Existe um povo que a bandeira empresta p'ra cobrir tanta infâmia e covardia.",
  'Meu canto de morte, guerreiros, ouvi: sou filho das selvas, nas selvas cresci.',
  'Se eu morresse amanhã, viria ao menos fechar meus olhos minha triste irmã.',
  'E naquela terra encharcada e fumegante, naquela umidade quente e lodosa, começou a minhocar, a esfervilhar, a crescer, um mundo, uma coisa viva.',
  'Só me interessa o que não é meu. Lei do homem. Lei do antropófago.',
  'Esta é a ditosa pátria minha amada.',
  'Criança! não verás nenhum país como este!',
  'Salve, lindo pendão da esperança, salve, símbolo augusto da paz!',
  'Era no tempo do rei.',
  'Menina e moça me levaram de casa de minha mãe para muito longe.',
  'Há anos raiou no céu fluminense uma nova estrela.',
  'Alma minha gentil, que te partiste tão cedo desta vida descontente.',
  'Erros meus, má fortuna, amor ardente em minha perdição se conjuraram.',
  'Navegar é preciso, viver não é preciso.',
];

describe('frases embutidas em domínio público (2.14)', () => {
  it('traz exatamente 60 frases', () => {
    expect(BUILT_IN_QUOTES).toHaveLength(60);
  });

  it('não traz as frases irônicas ou sombrias que foram trocadas', () => {
    const texts = BUILT_IN_QUOTES.map((quote) => quote.text);
    for (const removed of FRASES_TIRADAS) {
      expect(texts).not.toContain(removed);
    }
  });

  it('atribui "A vida é uma ópera" a Dom Casmurro, não a Brás Cubas', () => {
    const opera = BUILT_IN_QUOTES.find(
      (quote) => quote.text === 'A vida é uma ópera, e uma grande ópera.',
    );
    expect(opera?.author).toBe('Machado de Assis');
    expect(opera?.source).toBe('Dom Casmurro, 1899');
  });

  it('corrige as obras das frases que estavam com a fonte errada', () => {
    const sourceOf = (text: string): string | undefined =>
      BUILT_IN_QUOTES.find((quote) => quote.text === text)?.source;
    expect(
      sourceOf('Ser poeta é ser mais alto, é ser maior do que os homens! Morder como quem beija!'),
    ).toBe('Charneca em Flor, 1931');
    expect(sourceOf('Ama, com fé e orgulho, a terra em que nasceste!')).toBe(
      'Poesias Infantis, 1904',
    );
    expect(sourceOf('Longe do estéril turbilhão da rua, beneditino, escreve!')).toBe('Tarde, 1919');
  });

  it('cada frase tem texto, autor e fonte de obra e ano', () => {
    for (const quote of BUILT_IN_QUOTES) {
      expect(quote.text.trim().length).toBeGreaterThan(0);
      expect(quote.author.trim().length).toBeGreaterThan(0);
      expect(quote.source.trim().length).toBeGreaterThan(0);
      expect(quote.source).toMatch(/\d{3,4}/u);
    }
  });

  it('não repete a mesma frase', () => {
    const texts = BUILT_IN_QUOTES.map((quote) => quote.text);
    expect(new Set(texts).size).toBe(texts.length);
  });

  it('respeita os tetos de texto e autor', () => {
    for (const quote of BUILT_IN_QUOTES) {
      expect(quote.text.length).toBeLessThanOrEqual(LIMITS.quoteText);
      expect(quote.author.length).toBeLessThanOrEqual(LIMITS.quoteAuthor);
      expect(quote.source.length).toBeLessThanOrEqual(LIMITS.quoteText);
    }
  });
});
