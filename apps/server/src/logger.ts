const DENIED_FIELDS = [
  'body',
  'cookie',
  'password',
  'token',
  'authorization',
  'secret',
  'passphrase',
] as const;

type DeniedField = (typeof DENIED_FIELDS)[number];

type Fields = Readonly<
  Record<string, string | number | boolean> & {
    readonly [Key in DeniedField]?: never;
  }
>;

type Sink = (line: string) => void;

export interface LineLogger {
  info(message: string, fields?: Fields): void;
  warn(message: string, fields?: Fields): void;
  error(message: string, fields?: Fields): void;
}

const DENIED_SET: ReadonlySet<string> = new Set(DENIED_FIELDS);

function safeFields(fields: Fields | undefined): Record<string, string | number | boolean> {
  const safe: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(fields ?? {})) {
    if (!DENIED_SET.has(key.toLowerCase())) {
      safe[key] = value;
    }
  }
  return safe;
}

export function createLineLogger(sink: Sink, now: () => number = Date.now): LineLogger {
  const write = (level: string, message: string, fields?: Fields): void => {
    sink(
      JSON.stringify({
        time: new Date(now()).toISOString(),
        level,
        message,
        ...safeFields(fields),
      }),
    );
  };
  const logger: LineLogger = {
    info: (message, fields) => {
      write('info', message, fields);
    },
    warn: (message, fields) => {
      write('warn', message, fields);
    },
    error: (message, fields) => {
      write('error', message, fields);
    },
  };
  return logger;
}
