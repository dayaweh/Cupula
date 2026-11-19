import type { CupolaRole, LifeArea, ProjectDetail } from '@cupula/contracts';
import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { getProject, getProjectTasks } from '../../api/projects.ts';
import type { FakeApi } from '../../test/fake-api.ts';
import { ProjectDetailPage } from './detail.tsx';

/**
 * Apoio dos testes da página de detalhe do projeto (contrato da fase 6, seção 7.4).
 *
 * O harness monta os mesmos provedores da tela real (i18n, React Query e toast) sobre a
 * fake-api, como `board.test.tsx`. `loadProject` lê o detalhe pela rota pública, para o teste
 * de componente receber exatamente o que o servidor manda.
 */

export function renderDetailView(api: FakeApi, entry: string, element: ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  const view = render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <MemoryRouter initialEntries={[entry]}>{element}</MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return { api, client, ...view };
}

/** A página inteira na rota `/projetos/:projectId`, como o roteador da pista D4 liga (7.1). */
export function renderProjectDetailPage(api: FakeApi, projectId: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  const view = render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <MemoryRouter initialEntries={[`/projetos/${projectId}`]}>
            <Routes>
              <Route path="/projetos/:projectId" element={<ProjectDetailPage />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return { api, client, ...view };
}

/** O detalhe do projeto pela rota `GET /projects/:id`, já dentro do fake instalado. */
export async function loadProject(api: FakeApi, projectId: string): Promise<ProjectDetail> {
  api.install();
  return getProject(projectId);
}

export async function loadTaskGroups(api: FakeApi, projectId: string) {
  api.install();
  return getProjectTasks(projectId);
}

/** Cria uma área da vida no estado do fake (o mesmo preparo de `board.test.tsx`). */
export function addLifeArea(api: FakeApi, name: string): LifeArea {
  const area: LifeArea = {
    id: api.id(),
    name,
    color: null,
    icon: null,
    position: api.lifeAreas.length,
    createdAt: api.now,
    updatedAt: api.now,
  };
  api.lifeAreas.push(area);
  return area;
}

/** Troca o papel do usuário do fake numa cúpula, como um membro importado (2.1). */
export function setRole(api: FakeApi, cupolaId: string, role: CupolaRole): void {
  const member = api.cupolaMembers.find(
    (item) => item.cupolaId === cupolaId && item.deletedAt === null,
  );
  if (member === undefined) throw new Error('Membro do fake ausente.');
  member.role = role;
}

/** O dia local de hoje no fuso do produto, como `board.test.tsx`. */
export function todayDay(now: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(now));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function shiftDay(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (date ?? 1) + days, 12))
    .toISOString()
    .slice(0, 10);
}
