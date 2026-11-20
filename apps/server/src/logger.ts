import type { Logger } from '@cupula/domain';

type Fields = Readonly<Record<string, string | number | boolean>>;
type Sink = (line: string) => void;

export function createLineLogger(sink: Sink, now: () => number = Date.now): Logger {
  const write = (level: string, message: string, fields?: Fields): void => {
    sink(JSON.stringify({ time: new Date(now()).toISOString(), level, message, ...fields }));
  };
  return {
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
}
