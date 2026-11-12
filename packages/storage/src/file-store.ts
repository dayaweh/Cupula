/**
 * Armazenamento de blobs imutáveis endereçados por id.
 * Não cifra nada: recebe e devolve bytes; a cifra é de quem chama.
 */
export interface FileStore {
  /** Grava um blob novo. Lança `FileAlreadyExistsError` se a chave já existir. */
  put(key: string, data: Buffer): Promise<void>;
  /** Lança `FileNotFoundError` se a chave não existir. */
  get(key: string): Promise<Buffer>;
  /** Idempotente: apagar chave inexistente não é erro. */
  delete(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  list(): AsyncIterable<string>;
  /** Lança `FileNotFoundError` se a chave não existir. */
  stat(key: string): Promise<{ size: number }>;
}
