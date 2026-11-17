import type { LifeWheelSaveInput } from '@cupula/contracts';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { agendaKeys } from './agenda-hooks.ts';
import * as lifeWheelApi from './life-wheel.ts';

/**
 * Hooks da Roda da Vida (contrato da fase 4, seções 2.7, 4.4, 5.3 e 5.5).
 *
 * A Roda é uma avaliação por mês (`AAAA-MM`), com as áreas da vida do usuário na ordem delas.
 * A leitura é por intervalo (até 24 meses); a escrita substitui **o mês inteiro** numa
 * transação, então a invalidação é do prefixo `['life-wheel']`, mais a atividade (4.4).
 *
 * As áreas em si continuam em `['life-areas']` (`hooks.ts`): a tela combina as duas consultas.
 */

export const lifeWheelKeys = {
  /** Prefixo de tudo que é Roda da Vida (5.5). */
  all: ['life-wheel'] as const,
  range: (from: string, to: string) => ['life-wheel', 'range', from, to] as const,
  /** A avaliação de um mês só, para a tela de avaliação (7.1). */
  month: (month: string) => ['life-wheel', 'month', month] as const,
} as const;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

/** `GET /life-wheel?from=&to=`: os meses avaliados no intervalo, do mais antigo ao mais novo. */
export function useLifeWheel(from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: lifeWheelKeys.range(from, to),
    queryFn: ({ signal }) => lifeWheelApi.listLifeWheel(from, to, signal),
    enabled,
  });
}

/**
 * A avaliação de um mês: a mesma rota com `from = to = month`. A chave própria evita que a
 * tela de avaliação dependa do intervalo do radar que estiver aberto.
 */
export function useLifeWheelMonth(month: string, enabled = true) {
  return useQuery({
    queryKey: lifeWheelKeys.month(month),
    queryFn: ({ signal }) => lifeWheelApi.listLifeWheel(month, month, signal),
    enabled,
  });
}

export interface SaveLifeWheelVariables {
  readonly month: string;
  readonly input: LifeWheelSaveInput;
}

/**
 * `PUT /life-wheel/:month`: substitui o mês inteiro. O mês devolvido semeia a chave da
 * avaliação e o prefixo é refeito, para o radar e a evolução acompanharem (4.4).
 */
export function useSaveLifeWheel() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ month, input }: SaveLifeWheelVariables) =>
      lifeWheelApi.saveLifeWheelMonth(month, input),
    onSuccess: (saved) => {
      client.setQueryData(lifeWheelKeys.month(saved.month), { items: [saved] });
      return invalidate(client, [lifeWheelKeys.all, agendaKeys.activity]);
    },
  });
}
