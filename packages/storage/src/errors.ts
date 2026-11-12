/** A chave não é um id válido (UUID em minúsculas). */
export class InvalidStorageKeyError extends Error {
  override name = 'InvalidStorageKeyError';
  constructor() {
    // A chave recusada não entra na mensagem: pode ser entrada hostil e iria parar no log.
    super('Chave de armazenamento inválida.');
  }
}

/** Não existe arquivo gravado com essa chave. */
export class FileNotFoundError extends Error {
  override name = 'FileNotFoundError';
  constructor() {
    super('Arquivo não encontrado no armazenamento.');
  }
}

/** Já existe arquivo com essa chave; blobs são imutáveis. */
export class FileAlreadyExistsError extends Error {
  override name = 'FileAlreadyExistsError';
  constructor() {
    super('Já existe um arquivo com essa chave no armazenamento.');
  }
}
