/**
 * Bloco lazy da área de Finanças (contrato da fase 5, seção 7.1). O `router.tsx` importa
 * daqui, então a Tela Inicial não baixa nada desta área até alguém abrir `/financas`.
 * Cada tela vive no próprio módulo; as pistas D2 (casca, contas, lançamentos), D3 (cartão e
 * recorrências), D4 (visão geral, orçamento, relatórios) e D5 (importação) editam só os seus.
 */
export { FinanceArea } from './finance-area.tsx';
export { FinanceOverviewPage } from './overview-page.tsx';
export { FinanceTransactionsPage } from './transactions-page.tsx';
export { FinanceAccountsPage } from './accounts-page.tsx';
export { FinanceAccountDetailPage } from './account-detail-page.tsx';
export { FinanceBudgetPage } from './budget-page.tsx';
export { FinanceRecurrencesPage } from './recurrences-page.tsx';
export { FinanceReportsPage } from './reports-page.tsx';
export { FinanceImportPage } from './import-page.tsx';
