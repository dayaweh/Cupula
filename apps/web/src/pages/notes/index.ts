/**
 * Bloco lazy da área de Anotações (contrato da fase 1, seção 7.1). O `router.tsx` importa
 * daqui, então a Tela Inicial não baixa nada desta área até alguém abrir `/anotacoes`.
 */
export {
  NotesHomePage,
  NotesOpenPagePlaceholder,
  NotesSectionPlaceholderPage,
  type NotesSection,
} from './notes-home.tsx';
export { NotesShell } from './notes-shell.tsx';
