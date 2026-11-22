export class InvalidPasswordError extends Error {
  override name = 'InvalidPasswordError';
  constructor() {
    super('Senha incorreta ou cofre de chaves inválido.');
  }
}

export class InvalidKeystoreError extends Error {
  override name = 'InvalidKeystoreError';
}

export class DecryptionError extends Error {
  override name = 'DecryptionError';
  constructor() {
    super('Não foi possível decifrar o conteúdo.');
  }
}

export class WeakPasswordError extends Error {
  override name = 'WeakPasswordError';
}

export class InvalidKeyError extends Error {
  override name = 'InvalidKeyError';
  constructor() {
    super('A chave precisa ter exatamente 32 bytes.');
  }
}
