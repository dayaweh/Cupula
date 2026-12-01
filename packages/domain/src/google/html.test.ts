import { describe, expect, it } from 'vitest';
import { decodeEntitiesOnce, flattenHtml } from './html.ts';

const HOSTILE_SAMPLES = [
  '<p>Oi</p>',
  '<div>um</div><div>dois</div>',
  'linha 1<br>linha 2<br/>linha 3<br />linha 4',
  '<ul><li>a</li><li>b</li></ul>',
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  '&amp;amp;',
  '&lt;script&gt;alert(1)&lt;/script&gt;',
  '<a href="javascript:alert(1)">link</a>',
  '<p>texto &amp; mais</p>',
  '<>',
  '<a><>',
  'texto\u0000com\u0007controle',
  'linha\n\n\n\noutra',
];

describe('S21 — flattenHtml achata HTML de fora', () => {
  it('remove tags de bloco e mantém o texto', () => {
    expect(flattenHtml('<p>Oi</p>')).toBe('Oi');
    expect(flattenHtml('<p>Oi</p><p>Tudo bem?</p>')).toBe('Oi\nTudo bem?');
    expect(flattenHtml('<div>um</div><div>dois</div>')).toBe('um\ndois');
    expect(flattenHtml('<ul><li>a</li><li>b</li></ul>')).toBe('a\nb');
  });

  it('trata as variações de <br> como quebra de linha', () => {
    expect(flattenHtml('linha 1<br>linha 2')).toBe('linha 1\nlinha 2');
    expect(flattenHtml('linha 1<br/>linha 2')).toBe('linha 1\nlinha 2');
    expect(flattenHtml('linha 1<br />linha 2')).toBe('linha 1\nlinha 2');
    expect(flattenHtml('linha 1<BR class="x">linha 2')).toBe('linha 1\nlinha 2');
  });

  it('decodifica as cinco entidades básicas', () => {
    expect(flattenHtml('A &amp; B')).toBe('A & B');
    expect(flattenHtml('1 &lt; 2')).toBe('1 < 2');
    expect(flattenHtml('&quot;oi&quot;')).toBe('"oi"');
    expect(flattenHtml('it&#39;s')).toBe("it's");
    expect(flattenHtml('it&apos;s')).toBe("it's");
  });

  it('entidade que revela uma tag não deixa HTML entrar no app', () => {
    expect(flattenHtml('&lt;tag&gt;')).toBe('');
    expect(flattenHtml('&lt;script&gt;alert(1)&lt;/script&gt;')).toBe('alert(1)');
  });

  it('decodifica até a forma estável: &amp;amp; vira &', () => {
    expect(flattenHtml('&amp;amp;')).toBe('&');
    expect(flattenHtml('&amp;lt;')).toBe('<');
  });

  it('decodifica uma vez: &amp;lt; vira &lt; e não <', () => {
    expect(decodeEntitiesOnce('&amp;lt;')).toBe('&lt;');
    expect(decodeEntitiesOnce('&amp;amp;')).toBe('&amp;');
    expect(decodeEntitiesOnce('A &amp; B &lt; C')).toBe('A & B < C');
  });

  it('não deixa <script> nem <img onerror> voltarem como tag', () => {
    const script = flattenHtml('<script>alert(1)</script>');
    expect(script).toBe('alert(1)');
    expect(script).not.toContain('<');
    const image = flattenHtml('<img src=x onerror=alert(1)>');
    expect(image).toBe('');
    expect(image).not.toContain('<');
    expect(flattenHtml('<p>antes</p><script>alert(1)</script><p>depois</p>')).toBe(
      'antes\nalert(1)depois',
    );
  });

  it('HTML escapado vira texto puro, nunca tag de novo', () => {
    expect(flattenHtml('&lt;b&gt;forte&lt;/b&gt;')).toBe('forte');
  });

  it('remove caracteres de controle e preserva quebra de linha e tabulação', () => {
    expect(flattenHtml('a\u0000b\u0007c')).toBe('abc');
    expect(flattenHtml('a\tb')).toBe('a\tb');
    expect(flattenHtml('a\nb')).toBe('a\nb');
    expect(flattenHtml('a\r\nb')).toBe('a\nb');
    expect(flattenHtml('a\rb')).toBe('a\nb');
  });

  it('não deixa passar banner de direção', () => {
    expect(flattenHtml('a\u202eb')).toBe('a\u202eb');
    expect(flattenHtml('<b>a</b>')).toBe('a');
  });

  it('trunca em 10 000 caracteres por padrão', () => {
    const long = 'a'.repeat(10_050);
    const flat = flattenHtml(long);
    expect(flat).toHaveLength(10_000);
    expect(flattenHtml(long, 5)).toBe('aaaaa');
  });

  it('é idempotente em todas as amostras hostis', () => {
    for (const sample of HOSTILE_SAMPLES) {
      const once = flattenHtml(sample);
      expect(flattenHtml(once)).toBe(once);
    }
    const long = `<p>${'a'.repeat(20_000)}</p>`;
    const once = flattenHtml(long);
    expect(flattenHtml(once)).toBe(once);
  });

  it('SEG-3-01: 1 MiB de `<` sem `>` é cortado e achatado em tempo limitado', () => {
    const hostile = '<'.repeat(1_024 * 1_024);
    const startedAt = performance.now();
    const flat = flattenHtml(hostile, 10_000);
    const elapsed = performance.now() - startedAt;
    expect(elapsed).toBeLessThan(1_000);
    expect(flat).toHaveLength(10_000);
    expect(flat).not.toContain('>');
    expect(flattenHtml(flat)).toBe(flat);
  });

  it('é idempotente em entidade aninhada funda', () => {
    let deep = '&';
    for (let level = 0; level < 20; level += 1) {
      deep = deep.replace('&', '&amp;');
    }
    const once = flattenHtml(deep);
    expect(once).toBe('&');
    expect(flattenHtml(once)).toBe(once);
  });
});
