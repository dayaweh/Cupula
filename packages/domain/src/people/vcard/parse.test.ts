import { describe, expect, it } from 'vitest';
import type { VCardFileError } from './parse.ts';
import { VCardFileError as VCardFileErrorClass, parseVCard } from './parse.ts';

function card(lines: readonly string[], version = '3.0'): string {
  return ['BEGIN:VCARD', `VERSION:${version}`, ...lines, 'END:VCARD'].join('\r\n');
}

function png(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12, 'ascii');
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  bytes[24] = 8;
  bytes[25] = 6;
  return bytes;
}

function expectFileError(text: string, reason: VCardFileError['reason']): void {
  let caught: unknown = null;
  try {
    parseVCard(text);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(VCardFileErrorClass);
  expect((caught as VCardFileError).reason).toBe(reason);
}

describe('vCard: gramática', () => {
  it('lê um cartão 3.0 com os campos do mapa', () => {
    const text = card([
      'FN:Helena Prado',
      'N:Prado;Helena;;;',
      'NICKNAME:Hel',
      'ORG:Ateliê;Design',
      'TITLE:Arquiteta',
      'EMAIL;TYPE=work:helena@example.com',
      'TEL;TYPE=cel:tel:+55 (11) 98765-4321',
      'URL;TYPE=Instagram:https://instagram.com/helena',
      'BDAY:1992-11-12',
    ]);
    const [result] = parseVCard(text).cards;
    expect(result).toMatchObject({
      line: 1,
      name: 'Helena Prado',
      nickname: 'Hel',
      company: 'Ateliê',
      role: 'Arquiteta',
      emails: [{ label: 'work', address: 'helena@example.com' }],
      phones: [{ label: 'cel', number: '+55 (11) 98765-4321' }],
      links: [{ label: 'Instagram', url: 'https://instagram.com/helena' }],
      birthday: { month: 11, day: 12, year: 1992 },
      error: null,
    });
  });

  it('aceita vCard 4.0 e nome de propriedade em qualquer caixa', () => {
    const text = [
      'begin:vcard',
      'version:4.0',
      'fn:Tomás Rivera',
      'email:tomas@example.com',
      'end:vcard',
    ].join('\n');
    const [result] = parseVCard(text).cards;
    expect(result).toMatchObject({
      name: 'Tomás Rivera',
      emails: [{ label: 'Pessoal', address: 'tomas@example.com' }],
    });
  });

  it('desdobra linha que começa com espaço ou tab', () => {
    const text = card(['FN:Helena', ' Prado', '\tSouza']);
    expect(parseVCard(text).cards[0]?.name).toBe('HelenaPradoSouza');
  });

  it('aceita CRLF, LF e CR', () => {
    const lines = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Helena', 'END:VCARD'];
    for (const separator of ['\r\n', '\n', '\r']) {
      expect(parseVCard(lines.join(separator)).cards[0]?.name).toBe('Helena');
    }
  });

  it('ignora branco entre cartões mas recusa texto fora de cartão', () => {
    const text = `\r\n${card(['FN:Helena'])}\r\n\r\n${card(['FN:Tomás'])}\r\n`;
    expect(parseVCard(text).cards.map((item) => item.name)).toEqual(['Helena', 'Tomás']);
    expectFileError(`lixo\r\n${card(['FN:Helena'])}`, 'malformed');
  });

  it('recusa arquivo 2.1 e cartão sem versão', () => {
    expectFileError(card(['FN:Helena'], '2.1'), 'unsupported_version');
    expectFileError(['BEGIN:VCARD', 'FN:Helena', 'END:VCARD'].join('\r\n'), 'unsupported_version');
  });

  it('recusa cartão sem END ou com BEGIN sobrando', () => {
    expectFileError(['BEGIN:VCARD', 'VERSION:3.0', 'FN:Helena'].join('\r\n'), 'malformed');
    expectFileError(
      ['BEGIN:VCARD', 'VERSION:3.0', 'BEGIN:VCARD', 'FN:Helena', 'END:VCARD'].join('\r\n'),
      'malformed',
    );
  });

  it('ignora propriedades desconhecidas e as que não entram no modelo', () => {
    const text = card([
      'FN:Helena Prado',
      'NOTE:qualquer coisa',
      'ADR;TYPE=home:;;Rua A;São Paulo;;;',
      'IMPP:matrix:@helena:example.com',
      'CATEGORIES:família',
      'X-CUSTOM:valor',
      'item1.X-ABLABEL:Instagram',
    ]);
    const [result] = parseVCard(text).cards;
    expect(result?.error).toBeNull();
    expect(result?.name).toBe('Helena Prado');
  });

  it('recusa mais de 2 000 cartões', () => {
    const cards = Array.from({ length: 2_001 }, () => card(['FN:Alguém'])).join('\r\n');
    expectFileError(cards, 'too_many_cards');
  });

  it('recusa linha desdobrada acima de 10 000 caracteres', () => {
    const text = card([`FN:${'a'.repeat(10_000)}`]);
    expectFileError(text, 'line_too_long');
  });
});

describe('vCard: nome', () => {
  it('usa given family do N quando falta o FN', () => {
    const text = card(['N:Prado;Helena;;;']);
    expect(parseVCard(text).cards[0]?.name).toBe('Helena Prado');
  });

  it('mantém ponto e vírgula escapado dentro do componente', () => {
    expect(parseVCard(card(['N:Prado\\; Jr.;Helena;;;'])).cards[0]?.name).toBe('Helena Prado; Jr.');
    expect(
      parseVCard(card(['FN:Helena', 'ORG:Ateliê\\; Design;Arquitetura'])).cards[0]?.company,
    ).toBe('Ateliê; Design');
  });

  it('usa só o primeiro apelido e desfaz vírgula escapada', () => {
    expect(parseVCard(card(['FN:Helena', 'NICKNAME:Hel,Helena'])).cards[0]?.nickname).toBe('Hel');
    expect(parseVCard(card(['FN:Helena', 'NICKNAME:Hel\\,ena,Outra'])).cards[0]?.nickname).toBe(
      'Hel,ena',
    );
  });

  it('marca cartão sem nome', () => {
    const result = parseVCard(card(['TITLE:Arquiteta']));
    expect(result.cards[0]?.error).toBe('no_name');
    expect(result.errors).toEqual([{ line: 1, error: 'no_name' }]);
  });

  it('marca nome acima de 120 caracteres', () => {
    const text = card([`FN:${'a'.repeat(121)}`]);
    expect(parseVCard(text).cards[0]?.error).toBe('invalid_name');
  });

  it('conta o nome em unidades UTF-16, como a API da pessoa', () => {
    const text = card([`FN:${'😀'.repeat(61)}`]);
    expect(parseVCard(text).cards[0]?.error).toBe('invalid_name');
    expect(parseVCard(card(['FN:' + '😀'.repeat(60)])).cards[0]?.error).toBeNull();
  });

  it('marca valor com caractere de controle literal', () => {
    const text = card(['FN:Helena\u0001Prado']);
    expect(parseVCard(text).cards[0]?.error).toBe('invalid_value');
  });

  it('marca quebra de linha literal vinda de QUOTED-PRINTABLE como valor inválido', () => {
    const text = card(['FN;ENCODING=QUOTED-PRINTABLE:Helena=0APrado=0D']);
    const result = parseVCard(text).cards[0];
    expect(result?.error).toBe('invalid_value');
    expect(result?.name).toBe('Helena Prado');
  });

  it('lê QUOTED-PRINTABLE e CHARSET malformados sem quebrar o cartão', () => {
    const text = card([
      'FN;ENCODING=QUOTED-PRINTABLE;CHARSET=:Helena=ZZPrado=',
      'EMAIL;ENCODING=QUOTED-PRINTABLE;CHARSET=X-NADA:helena@example.com',
    ]);
    const result = parseVCard(text).cards[0];
    expect(result?.error).toBeNull();
    expect(result?.name).toBe('Helena=ZZPrado=');
    expect(result?.emails).toEqual([{ label: 'Pessoal', address: 'helena@example.com' }]);
  });

  it('marca propriedade singular repetida', () => {
    const text = card(['FN:Helena', 'FN:Outra']);
    expect(parseVCard(text).cards[0]?.error).toBe('duplicate_property');
  });

  it('marca cartão com mais de 200 propriedades', () => {
    const properties = Array.from(
      { length: 201 },
      (_, index) => `EMAIL:p${String(index)}@example.com`,
    );
    const text = card(['FN:Helena', ...properties]);
    expect(parseVCard(text).cards[0]?.error).toBe('too_many_properties');
  });

  it('remove marca de direção do texto exibido', () => {
    const text = card(['FN:Helena\u202EPrado']);
    expect(parseVCard(text).cards[0]?.name).toBe('HelenaPrado');
  });
});

describe('vCard: contato', () => {
  it('usa Pessoal quando o e-mail não tem TYPE e descarta e-mail inválido', () => {
    const text = card([
      'FN:Helena',
      'EMAIL:helena@example.com',
      'EMAIL:sem-arroba',
      'EMAIL:duas@arrobas@example.com',
      'EMAIL:espaco @example.com',
    ]);
    expect(parseVCard(text).cards[0]?.emails).toEqual([
      { label: 'Pessoal', address: 'helena@example.com' },
    ]);
  });

  it('aceita TYPE entre aspas com vírgula dentro', () => {
    const text = card(['FN:Helena', 'EMAIL;TYPE="trabalho, antigo":helena@example.com']);
    expect(parseVCard(text).cards[0]?.emails).toEqual([
      { label: 'trabalho, antigo', address: 'helena@example.com' },
    ]);
  });

  it('limpa caractere de controle e marca de direção do rótulo TYPE', () => {
    const text = card([
      'FN:Helena',
      'EMAIL;TYPE=tra\u0001ba\u202Elho:helena@example.com',
      'TEL;TYPE=cel\u0001ular:+55 11 98765-4321',
    ]);
    expect(parseVCard(text).cards[0]?.emails).toEqual([
      { label: 'trabalho', address: 'helena@example.com' },
    ]);
    expect(parseVCard(text).cards[0]?.phones).toEqual([
      { label: 'celular', number: '+55 11 98765-4321' },
    ]);
  });

  it('descarta e-mail acima de 254 caracteres', () => {
    const address = `${'a'.repeat(250)}@example.com`;
    expect(parseVCard(card(['FN:Helena', `EMAIL:${address}`])).cards[0]?.emails).toEqual([]);
  });

  it('tira tel: e recusa telefone com menos de 8 dígitos', () => {
    const text = card(['FN:Helena', 'TEL:tel:+55 11 98765-4321', 'TEL:1234']);
    expect(parseVCard(text).cards[0]?.phones).toEqual([
      { label: 'Pessoal', number: '+55 11 98765-4321' },
    ]);
  });

  it('aceita só URL http(s) sem usuário, com o host como rótulo padrão', () => {
    const text = card([
      'FN:Helena',
      'URL:https://instagram.com/helena',
      'URL:javascript:alert(1)',
      'URL:https://user:senha@example.com',
      'URL:ftp://example.com',
    ]);
    expect(parseVCard(text).cards[0]?.links).toEqual([
      { label: 'instagram.com', url: 'https://instagram.com/helena' },
    ]);
  });
});

describe('vCard: datas', () => {
  it.each([
    ['1992-11-12', { month: 11, day: 12, year: 1992 }],
    ['19921112', { month: 11, day: 12, year: 1992 }],
    ['--1112', { month: 11, day: 12, year: null }],
    ['--11-12', { month: 11, day: 12, year: null }],
    ['1992-11-12T00:00:00Z', { month: 11, day: 12, year: 1992 }],
  ])('lê BDAY %s', (value, expected) => {
    expect(parseVCard(card([`FN:Helena`, `BDAY:${value}`])).cards[0]?.birthday).toEqual(expected);
  });

  it('aceita 29/02 e ignora data inexistente', () => {
    expect(parseVCard(card(['FN:Helena', 'BDAY:1992-02-29'])).cards[0]?.birthday).toEqual({
      month: 2,
      day: 29,
      year: 1992,
    });
    expect(parseVCard(card(['FN:Helena', 'BDAY:1992-02-30'])).cards[0]?.birthday).toBeNull();
    expect(parseVCard(card(['FN:Helena', 'BDAY:1700-01-01'])).cards[0]?.birthday).toBeNull();
  });

  it('lê ANNIVERSARY e X-ANNIVERSARY como data anual', () => {
    for (const property of ['ANNIVERSARY', 'X-ANNIVERSARY']) {
      const text = card(['FN:Helena', `${property}:2018-05-03`]);
      expect(parseVCard(text).cards[0]?.anniversary).toEqual({
        label: 'Aniversário',
        month: 5,
        day: 3,
        year: 2018,
      });
    }
  });
});

describe('vCard: escapes e QUOTED-PRINTABLE', () => {
  it('desfaz os escapes de barra, vírgula e ponto e vírgula', () => {
    const text = card(['FN:Helena\\, Prado\\; Silva\\\\']);
    expect(parseVCard(text).cards[0]?.name).toBe('Helena, Prado; Silva\\');
  });

  it('quebra de linha escapada vira espaço no nome de uma linha', () => {
    expect(parseVCard(card(['FN:Helena\\nPrado'])).cards[0]?.name).toBe('Helena Prado');
  });

  it('mantém escape solto no fim como literal', () => {
    expect(parseVCard(card(['FN:Helena\\'])).cards[0]?.name).toBe('Helena\\');
  });

  it('decodifica QUOTED-PRINTABLE com CHARSET UTF-8', () => {
    const text = card(['FN;ENCODING=QUOTED-PRINTABLE;CHARSET=UTF-8:Helena=20Prado=20S=C3=A1nchez']);
    expect(parseVCard(text).cards[0]?.name).toBe('Helena Prado Sánchez');
  });

  it('decodifica QUOTED-PRINTABLE com CHARSET ISO-8859-1', () => {
    const text = card(['FN;ENCODING=QUOTED-PRINTABLE;CHARSET=ISO-8859-1:Jo=E3o']);
    expect(parseVCard(text).cards[0]?.name).toBe('João');
  });

  it('decodifica QUOTED-PRINTABLE com CHARSET WINDOWS-1252', () => {
    const text = card(['FN;ENCODING=QUOTED-PRINTABLE;CHARSET=WINDOWS-1252:Jo=80o']);
    expect(parseVCard(text).cards[0]?.name).toBe('Jo€o');
  });

  it('ignora ENCODING desconhecido e lê o valor como está', () => {
    const text = card(['FN;ENCODING=X-WEIRD:Helena Prado']);
    expect(parseVCard(text).cards[0]?.name).toBe('Helena Prado');
  });
});

function photoOf(lines: readonly string[]) {
  return parseVCard(card(['FN:Helena', ...lines])).cards[0];
}

describe('vCard: foto', () => {
  it('ignora poliglota com marcação ativa embutida', () => {
    const bytes = Buffer.concat([png(100, 100), Buffer.from('<html><script>alert(1)</script>')]);
    const result = photoOf([`PHOTO;ENCODING=b:${bytes.toString('base64')}`]);
    expect(result?.photoState).toBe('ignored');
    expect(result?.photoReason).toBe('not_image');
  });

  it('guarda PNG quadrado até 512 px em BASE64', () => {
    const bytes = png(100, 100);
    const result = photoOf([`PHOTO;ENCODING=b:${bytes.toString('base64')}`]);
    expect(result?.photoState).toBe('kept');
    expect(result?.photoReason).toBeNull();
    expect(result?.photo).toMatchObject({ mime: 'image/png', width: 100, height: 100 });
    expect(Buffer.from(result?.photo?.bytes ?? new Uint8Array()).equals(bytes)).toBe(true);
    expect(result?.error).toBeNull();
  });

  it('aceita data URI image/png e ignora espaço na base64', () => {
    const bytes = png(64, 64);
    const payload = bytes.toString('base64').replace(/(.{20})/g, '$1 \r\n ');
    const result = photoOf([`PHOTO;VALUE=uri:data:image/png;base64,${payload}`]);
    expect(result?.photoState).toBe('kept');
    expect(result?.photo?.width).toBe(64);
  });

  it('recusa data URI que não é PNG, JPEG ou WEBP', () => {
    const result = photoOf(['PHOTO;VALUE=uri:data:text/html;base64,PGgxPk9pPC9oMT4=']);
    expect(result?.error).toBe('invalid_photo');
    expect(result?.photoState).toBe('ignored');
  });

  it('recusa base64 inválido', () => {
    expect(photoOf(['PHOTO;ENCODING=b:@@@nao-e-base64@@@'])?.error).toBe('invalid_photo');
  });

  it('recusa base64 decodificado acima do teto de bytes', () => {
    const result = parseVCard(
      card(['FN:Helena', `PHOTO;ENCODING=b:${png(100, 100).toString('base64')}`]),
      {
        maxPhotoBytes: 10,
      },
    ).cards[0];
    expect(result?.error).toBeNull();
    expect(result?.photoState).toBe('ignored');
    expect(result?.photoReason).toBe('too_large');
  });

  it('aceita foto de ~1 MiB acima do teto de linha e mantém', () => {
    const base = png(100, 100);
    const bytes = Buffer.concat([base, Buffer.alloc(1024 * 1024 - base.length)]);
    const result = photoOf([`PHOTO;ENCODING=b:${bytes.toString('base64')}`]);
    expect(result?.error).toBeNull();
    expect(result?.photoState).toBe('kept');
    expect(result?.photo?.bytes.byteLength).toBe(bytes.length);
  });

  it('ignora foto acima de 5 MiB com motivo, sem recusar o cartão', () => {
    const base = png(100, 100);
    const bytes = Buffer.concat([base, Buffer.alloc(5 * 1024 * 1024 + 1 - base.length)]);
    const result = photoOf([`PHOTO;ENCODING=b:${bytes.toString('base64')}`]);
    expect(result?.error).toBeNull();
    expect(result?.name).toBe('Helena');
    expect(result?.photoState).toBe('ignored');
    expect(result?.photoReason).toBe('too_large');
  });

  it('ignora SVG, HTML e URL remota como imagem', () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString('base64');
    const html = Buffer.from('<html><body>oi</body></html>').toString('base64');
    for (const value of [
      `PHOTO;ENCODING=b:${svg}`,
      `PHOTO;ENCODING=b:${html}`,
      'PHOTO:https://example.com/foto.png',
    ]) {
      const result = photoOf([value]);
      expect(result?.photoState).toBe('ignored');
      expect(result?.photoReason).toBe('not_image');
      expect(result?.error).toBeNull();
    }
  });

  it('ignora foto não quadrada e foto com lado acima de 512', () => {
    const nonSquare = photoOf([`PHOTO;ENCODING=b:${png(100, 200).toString('base64')}`]);
    expect(nonSquare?.photoState).toBe('ignored');
    expect(nonSquare?.photoReason).toBe('not_square');

    const large = photoOf([`PHOTO;ENCODING=b:${png(600, 600).toString('base64')}`]);
    expect(large?.photoState).toBe('ignored');
    expect(large?.photoReason).toBe('too_large');
  });

  it('marca PHOTO repetida como propriedade duplicada', () => {
    const payload = png(100, 100).toString('base64');
    const result = photoOf([`PHOTO;ENCODING=b:${payload}`, `PHOTO;ENCODING=b:${payload}`]);
    expect(result?.error).toBe('duplicate_property');
  });
});
