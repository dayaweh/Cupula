/** Senha incorreta ou cofre adulterado. Os dois casos são indistinguíveis de propósito. */
export class InvalidPasswordError extends Error {
  override name = 'InvalidPasswordError';
  constructor() {
    super('Senha incorreta ou cofre de chaves inválido.');
  }
}

/** O conteúdo de `keystore.json` não tem a forma esperada ou usa parâmetros fora dos limites. */
export class InvalidKeystoreError extends Error {
  override name = 'InvalidKeystoreError';
}

/** Falha ao decifrar um blob: formato inválido, chave errada, AAD errado ou dado adulterado. */
export class DecryptionError extends Error {
  override name = 'DecryptionError';
  constructor() {
    super('Não foi possível decifrar o conteúdo.');
  }
}

/** A senha não atende à política mínima. */
export class WeakPasswordError extends Error {
  override name = 'WeakPasswordError';
}

/** Chave com tamanho diferente de 32 bytes (erro de programação de quem chama). */
export class InvalidKeyError extends Error {
  override name = 'InvalidKeyError';
  constructor() {
    super('A chave precisa ter exatamente 32 bytes.');
  }
}
