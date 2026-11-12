/**
 * Chave de comparação do nome de uma tag, gravada em `tags.name_key`: nomes que só diferem
 * em espaços nas pontas, acentos, maiúsculas ou forma Unicode dão a mesma chave.
 * Função pura; não consulta o banco.
 */
export function tagNameKey(name: string): string {
  return (
    name
      .trim()
      // NFKC primeiro: junta formas de compatibilidade (largura total, ligaduras).
      .normalize('NFKC')
      // NFD separa a letra das marcas combinantes, que então são retiradas.
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLocaleLowerCase('pt-BR')
  );
}
