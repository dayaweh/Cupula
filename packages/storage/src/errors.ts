export class InvalidStorageKeyError extends Error {
  override name = 'InvalidStorageKeyError';
  constructor() {
    super('Chave de armazenamento inválida.');
  }
}

export class FileNotFoundError extends Error {
  override name = 'FileNotFoundError';
  constructor() {
    super('Arquivo não encontrado no armazenamento.');
  }
}

export class FileAlreadyExistsError extends Error {
  override name = 'FileAlreadyExistsError';
  constructor() {
    super('Já existe um arquivo com essa chave no armazenamento.');
  }
}
