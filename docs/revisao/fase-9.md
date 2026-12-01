# Revisão de código da fase 9 — Quadro dos Sonhos (pista R)

Revisão de `git diff a2185c9..HEAD`, conferida contra `docs/contratos/fase-9.md` (25/11/2026), na ordem do contrato: contrato × código → duplicação e erro de domínio → regressão de fases anteriores → correções propostas.

- **Não editei código.** Só este documento.
- As linhas citadas são as do **HEAD**. A árvore de trabalho tem edições em andamento das pistas S e F7 (`apps/server/src/routes/dreams-security.test.ts`, `apps/web/src/pages/dreams/canvas/canvas-controller.ts`, `packages/domain/src/external/openverse.ts`, entre outros). Onde a edição em voo muda o achado, digo no próprio achado.
- Os testes de confirmação ficaram **fora do repositório**, em `%TEMP%\rev9`, rodando com `npx vitest run --root <temp> --config <temp>` contra o código do repositório. Nenhum arquivo de teste entrou no projeto.

## Resumo por severidade

| Severidade | Quantos | Achados                    |
| ---------- | ------- | -------------------------- |
| Alta       | 4       | R9-01, R9-02, R9-03, R9-04 |
| Média      | 12      | R9-05 … R9-16              |
| Baixa      | 9       | R9-17 … R9-25              |

Confirmados com teste vermelho: **todos os altos e médios**, exceto R9-16 (que é um teste já vermelho no repositório, ver o próprio achado).

---

## Alta

### R9-01 · Criar sonho dentro de um quadro de cúpula responde 400 sempre

**Arquivos:**

- `apps/web/src/pages/dreams/dream-form.tsx:225-233` — o corpo do `POST /dreams` leva `cupolaId` só quando o campo do formulário foi escolhido; com `boardId`, o campo nasce vazio (`:155`).
- `apps/web/src/pages/dreams/dream-boards-page.tsx:706` — o `DreamForm` do quadro recebe `boardId={data.id}` e não o escopo do quadro.
- `packages/domain/src/services/dreams.ts:876-898` — o serviço exige `access.cupolaId === cupolaId`; sem `cupolaId`, o sonho é pessoal e o quadro é de cúpula → `ValidationError`.

**Cenário que falha:** em qualquer quadro de cúpula, "Novo sonho" → preencher o título → "Criar sonho". O `POST /dreams` sai com `{ title, boardId }` e sem `cupolaId`; o servidor responde 400 "Use Copiar para… para levar o sonho a outro escopo". O critério de pronto 11.1 (criar sonho na cúpula "Casa") é impossível pela tela — só criando na biblioteca e usando "Pôr no quadro…".

**Teste que falha (dois lados do mesmo furo):**

```tsx
it('criar sonho dentro de um quadro de cúpula manda o cupolaId do quadro', async () => {
  const api = new FakeApi();
  const cupola = api.addCupola('Casa');
  const board = api.addDreamBoard('Casa', { cupolaId: cupola.id });
  api.install();
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <DreamForm open onOpenChange={() => undefined} boardId={board.id} />
      </MemoryRouter>
    </AppProviders>,
  );

  const dialog = await screen.findByRole('dialog', { name: 'Novo sonho' });
  await user.type(within(dialog).getByLabelText('Título'), 'Casa de pedra');
  await user.click(within(dialog).getByRole('button', { name: 'Criar sonho' }));

  await waitFor(() => {
    expect(api.callsTo('POST', '/dreams').length).toBe(1);
  });
  const body = api.callsTo('POST', '/dreams')[0]?.body as Record<string, unknown>;
  expect(body).toMatchObject({ boardId: board.id, cupolaId: cupola.id });
  // hoje recebe { title, boardId } e o cupolaId fica undefined
});
```

```ts
it('o corpo que o formulário manda é aceito', () => {
  const cupolaId = seedCupola(ctxA, [{ ctx: ctxA, role: 'owner' }]);
  const board = boards.create(ctxA, { name: 'Casa', cupolaId });
  expect(() => dreams.create(ctxA, { title: 'Casa de pedra', boardId: board.id })).not.toThrow();
  // hoje: ValidationError "Use Copiar para… para levar o sonho a outro escopo."
});
```

**Correção proposta:** o `DreamForm` recebe o escopo do quadro (`cupolaId`/`scope`) e o usa no `create`; a opção "Cúpula" fica travada nesse escopo ao criar a partir de um quadro. Alternativa mais robusta, no servidor: quando `boardId` vem e `cupolaId` não, herdar `access.cupolaId` (e o dono, no caso pessoal) em vez de recusar — o vínculo com o quadro já define o escopo. Qualquer das duas passa no teste acima.

---

### R9-02 · O "principal por cúpula" é calculado com `user_id` do criador, mas o índice único é por cúpula

**Arquivos:** `packages/domain/src/services/dream-boards.ts:259-274` (`scopeWhere`/`mainBoard`), `:701-714` (promoção ao apagar), `:719-750` (`setMain`), `:423-432` (teto de quadros).

**Cenário que falha:**

1. Na cúpula "Casa", o membro B (editor) cria o primeiro quadro → principal (`create` deixa `isMain` quando `mainBoard(B, cupola)` não acha nada). O dono A cria o segundo → `insert(isMain)` estoura o único e cai no `insert(false)`.
2. A (owner da cúpula) aperta "Tornar principal" no quadro de A. `setMain` desliga só os principais de `user_id = A` (nenhum) e liga o de A → **`500`**: `SqliteError: UNIQUE constraint failed: dream_boards.cupola_id` (confirmado). O contrato 2.2 manda "uma escrita só, que tira de um e põe no outro".
3. A apaga o próprio quadro principal. A promoção procura candidato em `scopeWhere(row.userId = A, cupola)`, não acha o quadro de B e a cúpula fica **sem principal**, quebrando "exatamente um principal" (2.2) e o aviso da tela.

**Teste que falha:**

```ts
it('tornar principal o quadro do dono quando o principal é de outro membro', () => {
  const cupolaId = seedCupola(ctxA, [
    { ctx: ctxA, role: 'owner' },
    { ctx: ctxB, role: 'editor' },
  ]);
  const theirs = boards.create(ctxB, { name: 'Casa B', cupolaId }); // principal
  const mine = boards.create(ctxA, { name: 'Casa A', cupolaId }); // não principal
  boards.setMain(ctxA, mine.id); // hoje: UNIQUE constraint failed
  expect(
    boards
      .list(ctxA, { cupolaId })
      .items.filter((b) => b.isMain)
      .map((b) => b.id),
  ).toEqual([mine.id]);
});

it('apagar o principal promove o quadro de outro membro', () => {
  const cupolaId = seedCupola(ctxA, [
    { ctx: ctxA, role: 'owner' },
    { ctx: ctxB, role: 'editor' },
  ]);
  const mine = boards.create(ctxA, { name: 'Casa A', cupolaId });
  const theirs = boards.create(ctxB, { name: 'Casa B', cupolaId });
  boards.remove(ctxA, mine.id);
  expect(boards.list(ctxA, { cupolaId }).items.find((b) => b.id === theirs.id)?.isMain).toBe(true);
  // hoje: fica false — nenhum principal na cúpula
});
```

**Correção proposta:** o recorte de escopo de cúpula é `cupola_id` apenas; `user_id` só entra no escopo pessoal. Aplicar em `scopeWhere`, `mainBoard`, na promoção de `remove` e no "desligar o principal" de `setMain` (um `UPDATE` em toda a cúpula; e traduzir violação do único em 409, nunca 500). O teto de 50 quadros (R9-11) usa o mesmo recorte. A tela do "Apagar quadro" (2.2) também precisa dizer qual quadro virou principal: hoje `DELETE /dreams/boards/:id` devolve só `ok` e o diálogo (`dream-boards-page.tsx:754-766`, texto em `pt-BR.ts:6325-6327`) não avisa nada.

---

### R9-03 · O PUT do layout manda todos os itens e a pilha do Ctrl+Z sobrevive ao 409 — o desfazer apaga o layout do outro editor

**Arquivos:**

- `apps/web/src/pages/dreams/canvas/canvas-history.ts:69-85` — `layoutPayload` converte **todos** os itens; não há `diffLayout`, embora `packages/domain/src/dreams/layout.ts:108` já o tenha.
- `apps/web/src/pages/dreams/canvas/canvas-controller.ts:100-146` — `flush`/`apply` enviam a lista inteira.
- `apps/web/src/pages/dreams/canvas/canvas-controller.ts:82-86` — a pilha só é zerada quando o quadro muda de id; um `refetch` (409, criação de item pelo diálogo) atualiza `items` mas mantém pilha e estados antigos.
- `packages/domain/src/services/dream-boards.ts:961-1014` — o servidor grava o que veio; não há como saber o que mudou.

**Cenário que falha (perda de dados):** duas abas no mesmo quadro. A move o cartão X e grava; B move o cartão Y e recebe 409 (`saveCanvasStep` recarrega e avisa). B aperta Ctrl+Z: a pilha de B ainda tem o estado local antigo, com o X na posição velha e todos os itens; como `layoutPayload` manda tudo com a `layoutRevision` nova (recarregada), o PUT passa e **devolve o X de A para a posição antiga**, sem 409 e sem aviso. O mesmo vale para criar uma frase pelo diálogo: o item entra no servidor, mas a pilha local não o conhece; o próximo Ctrl+Z envia um layout sem o item novo.

**Teste que falha:**

```ts
it('o PUT leva só os itens alterados', () => {
  const first = item({ id: 'a', x: 0 });
  const moved = item({ id: 'b', x: 40 });
  expect(layoutPayload([first, moved], 2).items.map((i) => i.id)).toEqual(['b']);
  // hoje: ['a', 'b'] — o contrato 2.3/9.3 pede só os alterados
});
```

**Correção proposta:** guardar a geometria anterior ao gesto e enviar `diffLayout(antes, depois)`; no 409 (e em todo refetch que não seja o retorno do nosso próprio PUT) **zerar a pilha** e reancorar no estado do servidor. Com isso o undo nunca reescreve item que o usuário não mexeu, e o R1 do contrato (409 + só alterados) passa a valer de verdade. A pista F5/S está mexendo em `canvas-controller.ts` agora, mas só com refs de `items`/`selectedIds`; o furo do payload e da pilha continua.

---

### R9-04 · "Marcar como realizado?" não existe nos cartões (só no detalhe)

**Arquivos:** `apps/web/src/pages/dreams/dream-card.tsx:22-79` (biblioteca), `apps/web/src/pages/dreams/board-mosaic.tsx:152-182` (mosaico), `apps/web/src/pages/dreams/canvas/canvas-card.ts:14-38` + `canvas-item.tsx:98-190` (área livre). O único consumidor de `realizedSuggestion` é `dream-detail.tsx:331,540-584`.

**Cenário que falha:** concluir a meta ligada a "Casa de pedra". O sino recebe o aviso e o detalhe mostra a sugestão, mas o cartão no quadro e na biblioteca segue igual: quem está no quadro (o lugar natural) não vê "Marcar como realizado?" nem "Agora não". Contraria a decisão 21 e a tabela 7.2, linha 21, que pede o botão **no cartão e no sino**.

**Teste que falha:**

```tsx
it('o cartão do sonho mostra a sugestão de realizado', () => {
  const api = new FakeApi();
  api.install();
  const dream = {
    /* Dream completo */ status: 'on_the_way',
    realizedSuggestion: { targetType: 'goal', targetId: 'g1', title: 'Juntar a entrada' },
  };
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <DreamCard dream={dream} />
      </MemoryRouter>
    </AppProviders>,
  );
  expect(screen.getByText(/Marcar como realizado/i)).toBeVisible();
  // hoje: não encontra o texto
});
```

**Correção proposta:** um componente único (ex.: `dream-suggestion.tsx`) usado no `DreamCard`, no `DreamCardBody` do mosaico e no cartão do canvas: aceitar abre o `RealizeDreamDialog`; "Agora não" chama `useDismissDreamSuggestion` com o `linkId` do `progress` correspondente. Incluir no `aria-label` do cartão do mosaico (7.3).

---

## Média

### R9-05 · Apagar meta ou lugar não desliga a ligação, que continua ocupando o teto de 10

**Arquivos:** `packages/domain/src/services/goals.ts:1304-1319` e `packages/domain/src/services/travel-places.ts:322-365` (o `remove` não toca em `dream_links`); `packages/domain/src/entities.ts:1692-1695` e `:1934-1937` só cobrem viagem e projeto; `packages/domain/src/services/dream-links.ts:384-388` conta as ligações vivas.

**Cenário que falha:** o contrato 2.6 diz "apagar o alvo apaga a ligação junto; o desfazer do alvo religa". Para meta e lugar a ligação fica viva (escondida pelas leituras porque o alvo sumiu). Depois de apagar 10 metas que já tinham virado sonho, o 11º "Ligar a…" responde **409** "Um sonho tem no máximo 10 ligações" mesmo com zero ligações visíveis no cartão. O projeto e a viagem fazem certo (soft delete + restauração no retrato), então a regra está em dois lugares com resultados diferentes.

**Teste que falha:**

```ts
it('a meta apagada não ocupa o teto de ligações', () => {
  const dream = dreams.create(ctx, { title: 'Casa de pedra' });
  for (let i = 0; i < 10; i += 1) {
    const goal = goals.create(ctx, { title: `Meta ${i}`, kind: 'boolean' });
    links.link(ctx, dream.id, { targetType: 'goal', targetId: goal.id });
    goals.remove(ctx, goal.id);
  }
  const extra = goals.create(ctx, { title: 'Meta nova', kind: 'boolean' });
  expect(() => links.link(ctx, dream.id, { targetType: 'goal', targetId: extra.id })).not.toThrow();
  // hoje: ConflictError "Um sonho tem no máximo 10 ligações."
});
```

**Correção proposta:** no `remove` de meta e de lugar, `db.update(dreamLinks).set(softDelete(now))` para `target_type`/`target_id` na mesma transação, e incluir `dream_links` nos retratos/handlers de `goalDeleteUndo` e do lugar (como já foi feito em `travelTripDeleteUndo`/`projectDeleteUndo`). Assim o teto, o `impact` e o desfazer contam a mesma coisa.

---

### R9-06 · Desfazer "Transformar em" deixa o alvo criado na busca

**Arquivo:** `packages/domain/src/entities.ts:1069-1103` — o `restore` apaga o alvo com `registry.setDeleted` (`:1100`), que só escreve `deleted_at`; não passa pelo `syncSearch` da entidade nem pelo handler de exclusão dela.

**Cenário que falha:** transformar "Casa de pedra com vista" em meta e desfazer. O sonho volta ao status anterior e a ligação some, mas a meta continua no índice de busca: `GET /search?q=Casa de pedra com vista` devolve um `goal` que responde 404 ao abrir (o `stillVisible` não cobre `goal`, `packages/domain/src/services/search.ts:126-200`). O mesmo vale para projeto e viagem criados pela transformação.

**Teste que falha:**

```ts
it('tira o alvo criado da busca', () => {
  const dream = dreams.create(ctx, { title: 'Casa de pedra com vista' });
  links.transform(ctx, dream.id, { target: 'goal', fields: { kind: 'boolean' } });
  const entry = activity
    .list(ctx, { limit: 10 })
    .items.find((i) => i.entityType === 'dream_transform');
  activity.undo(ctx, entry.id);
  const hits = createSearchService(core).query(ctx, { q: 'Casa de pedra com vista', limit: 20 });
  expect(hits.items.filter((h) => h.entityType === 'goal')).toEqual([]);
  // hoje: devolve o goal apagado
});
```

**Correção proposta:** no laço de `dreamTransformUndo.restore`, apagar o alvo pelo caminho da entidade (o mesmo usado por `goals.remove`/`projects.remove`, chamado dentro da transação do desfazer), ou, no mínimo, chamar `core.syncSearch(targetOwnerId, targetType, targetId, null)` depois do `setDeleted`. O retrato já guarda `target.userId`; usar esse dono.

---

### R9-07 · O lembrete trimestral de revisitar nasce ~30 dias antes

**Arquivo:** `packages/domain/src/services/reminder-horizon.ts:1281-1338` com `REMINDER_HORIZON_DAYS = 30` (`:85`).

**Cenário que falha:** ativar "A cada três meses" hoje e não abrir o quadro. Aos 60 dias, o dia devido (+90) já caiu dentro da janela de 30 dias, então o horizonte cria a ocorrência **na hora** — o sino mostra "Faz três meses que você não visita seu Quadro dos Sonhos" um mês antes. O contrato 2.13 pede a ocorrência "às 09:00 locais do dia em que vence o intervalo (30 ou 90 dias)". O mensal passa raspando (o dia devido fica no limite da janela), o trimestral não.

**Teste que falha:**

```ts
it('só avisa no dia em que vence o trimestre', () => {
  settings.patch(ctx, { dreams: { revisit: 'quarterly' } });
  clock.advance(61 * DAY_MS);
  refreshReminderHorizon(core, ctx);
  expect(reminders.list(ctx, {}).items.filter((r) => r.entityType === 'dream_revisit')).toEqual([]);
  // hoje: já existe a ocorrência (dueAt = dia 90)
});
```

**Correção proposta:** o coletor de revisitar não deve depender da janela de 30 dias: calcular o próximo dia devido e criar a ocorrência com `occurrenceAt`/`dueAt` no dia devido mesmo que ele esteja além do horizonte (a pendência fica guardada e o sino só a mostra no dia), ou reduzir o intervalo trimestral a um valor dentro da janela — mas isso muda a decisão 9. Preferir a primeira e registrar no contrato que `dream_revisit` é a exceção à janela de 30 dias.

---

### R9-08 · Apagar o sonho não limpa na hora a sugestão de realizado

**Arquivo:** `packages/domain/src/services/dreams.ts:1006-1052` — o `remove` apaga itens, ligações, menções, tags e o sonho, mas não chama `clearPendingForItemEverywhere('dream_realized', linkId)`. Só o próximo `refreshReminderHorizon` limpa (`reminder-horizon.ts:1693-1724` via `liveDreamRealizedIds`).

**Cenário que falha:** com o aviso "Você concluiu a meta… Marcar 'Casa de pedra' como realizado?" no sino, apagar o sonho. A pendência e a notificação continuam no sino (com o título do sonho apagado) até a rodada diária do horizonte. O contrato 2.13 manda limpar ao apagar o sonho, e o caminho de "Agora não" e de desligar a ligação já limpa na hora — a regra ficou em dois lugares com resultados diferentes.

**Teste que falha:**

```ts
it('o aviso de realizado some na hora', () => {
  const goal = goals.create(ctx, { title: 'Juntar a entrada', kind: 'boolean' });
  const dream = dreams.create(ctx, { title: 'Casa de pedra' });
  links.link(ctx, dream.id, { targetType: 'goal', targetId: goal.id });
  goals.complete(ctx, goal.id);
  refreshReminderHorizon(core, ctx);
  dreams.remove(ctx, dream.id);
  expect(reminders.list(ctx, {}).items.filter((r) => r.entityType === 'dream_realized')).toEqual(
    [],
  );
  // hoje: a pendência continua
});
```

**Correção proposta:** antes de apagar, percorrer as ligações vivas do sonho e chamar `reminders.clearPendingForItemEverywhere('dream_realized', linkId)` (o `realize` já faz exatamente isso, `dreams.ts:1176-1183`). O mesmo vale para o `realize` em cúpula: já está correto.

---

### R9-09 · Membro removido da cúpula continua com o aviso de realizado no sino

**Arquivo:** `packages/domain/src/services/reminder-horizon.ts:1251-1271` (`liveDreamRealizedIds`) e `packages/domain/src/services/reminders.ts:245-262` (`itemIsLive`).

**Cenário que falha:** B é editor da cúpula "Casa", ligou uma meta pessoal ao sonho "Casa de pedra" e recebeu o aviso. A remove B da cúpula. B perde o quadro e o sonho (404), mas o sino de B mantém "Marcar 'Casa de pedra' como realizado?" indefinidamente: `liveDreamRealizedIds` só confere ligação viva e sonho não realizado, e a varredura mantém ocorrências futuras que não foram lidas nesta rodada. Para viagem o código checa o papel (`travelVisibleFilter`); para sonho não.

**Teste que falha:**

```ts
it('não fica com o aviso de realizado do sonho da cúpula', () => {
  const cupolaId = seedCupola(ctxA, [
    { ctx: ctxA, role: 'owner' },
    { ctx: ctxB, role: 'editor' },
  ]);
  const dream = dreams.create(ctxA, { title: 'Casa de pedra', cupolaId });
  const goal = goals.create(ctxB, { title: 'Juntar a entrada', kind: 'boolean' });
  links.link(ctxB, dream.id, { targetType: 'goal', targetId: goal.id });
  goals.complete(ctxB, goal.id);
  refreshReminderHorizon(core, ctxB);
  removeMember(ctxB); // deleted_at em cupola_members
  clock.advance(2 * DAY_MS);
  refreshReminderHorizon(core, ctxB);
  expect(reminders.list(ctxB, {}).items.filter((r) => r.entityType === 'dream_realized')).toEqual(
    [],
  );
  // hoje: a pendência continua
});
```

**Correção proposta:** em `liveDreamRealizedIds` (e no `itemIsLive` de `dream_realized`), juntar `dreams` e checar `dreamRoleOf(db, userId, dream) !== null`; sem papel, `discardPending`. É a mesma porta única de `dreams/access.ts`, como o resto.

---

### R9-10 · O seletor de "Fotos do app" oferece foto de viagem de cúpula que o membro não consegue baixar

**Arquivos:** `packages/domain/src/services/dream-images.ts:449-479` (galeria das viagens, pela cúpula da viagem) e `:546-576` (`appPhotos`), contra `packages/domain/src/services/files.ts:204-235` (`authorizeFile` só conhece citação de página e referência de sonho).

**Cenário que falha:** A sobe fotos na viagem "Sintra" da cúpula "Casa". B (membro) abre o seletor, vê a foto e clica. O navegador baixa a original por `GET /files/:id` — o arquivo é de A, não é citado por página nem por sonho → **404**. A 2.10(b) manda o seletor listar "as fotos que o usuário pode ler"; a leitura do arquivo não acompanha a leitura da viagem. Em cúpula, isso torna a aba "Fotos do app" inutilizável para tudo que não foi subido por quem está usando.

**Teste que falha:**

```ts
it('o membro lê a foto que o seletor oferece', async () => {
  const cupolaId = seedCupola(ctxA, [
    { ctx: ctxA, role: 'owner' },
    { ctx: ctxB, role: 'viewer' },
  ]);
  const trip = trips.create(ctxA, { name: 'Sintra', cupolaId });
  const photo = await travelPhotos.upload(ctxA, trip.id, PNG, 'sintra.png');
  expect(
    dreamImages.appPhotos(ctxB, { limit: 50 }).items.some((i) => i.fileId === photo.fileId),
  ).toBe(true);
  await expect(files.getContent(ctxB, photo.fileId)).resolves.toBeDefined();
  // hoje: NotFoundError "Arquivo não encontrado."
});
```

**Correção proposta:** acrescentar a referência de viagem em `authorizeFile` (para leitura, se `travelRoleOf(db, ctx.userId, trip) !== null`, reusando `travel/access.ts`), ao lado de `dreamReferencesFile`; a foto da capa também passa a valer para a leitura. Alternativa: o `appPhotos` filtra pelo mesmo critério de `authorizeFile` — mas aí a galeria da viagem perde fotos legítimas. Preferir autorizar.

---

### R9-11 · Tetos não aplicados: item por quadro na criação, 1 000 sonhos na cópia e 50 quadros por cúpula

**Arquivos:**

- `packages/domain/src/services/dreams.ts:944` → `addBoardItem` (`:1535-1583`) não chama `assertItemCount`; só `dreamBoards.addItem` chama (`dream-boards.ts:412-421`).
- `packages/domain/src/services/dreams.ts:1315-1408` (`copyTo`) não chama `assertBelowLimit` (`:1495`).
- `packages/domain/src/services/dream-boards.ts:423-432` conta por `user_id` (ver R9-02).

**Cenário que falha:** (a) quadro com 300 itens: "Novo sonho" pelo quadro aceita o 301º item (o `POST /dreams/boards/:id/items` recusaria); (b) copiar sonhos até passar de 1 000 não responde 409; (c) em cúpula, cada membro pode criar 50 quadros, porque o teto é por criador. O contrato 2.10/6.9 fixa 1 000 / 50 / 300 e 409 ao estourar.

**Teste que falha:**

```ts
it('criar o sonho já no quadro cheio responde 409', () => {
  const board = boards.ensureMain(ctx);
  for (let i = 0; i < 300; i += 1) {
    const dream = dreams.create(ctx, { title: `Sonho ${i}` });
    boards.addItem(ctx, board.id, { kind: 'dream', dreamId: dream.id });
  }
  expect(() => dreams.create(ctx, { title: 'Sonho 301', boardId: board.id })).toThrow();
  // hoje: cria o item 301
});
```

**Correção proposta:** `create` chama `assertItemCount(boardId)` antes de `addBoardItem`; `copyTo` chama `assertBelowLimit(ctx.userId)` antes de inserir; `assertBoardCount` usa `cupola_id` quando o escopo é cúpula. Todos devolvem `ConflictError` (409).

---

### R9-12 · "Copiar para…" para o pessoal herda a área da vida de outro membro

**Arquivo:** `packages/domain/src/services/dreams.ts:1337-1342`.

**Cenário que falha:** A cria um sonho de cúpula com a área "Lar" (área de A). B copia para o próprio escopo pessoal. O sonho de B nasce com `life_area_id` de A: o detalhe mostra "Sem área" (o `useLifeAreas` de B não acha o id), o filtro "Área" não acha o sonho e a roda da vida não o conta. Nenhuma leitura quebra, mas o vínculo é órfão desde o nascimento. O contrato 2.12 só diz "área (só se o destino for pessoal; na cúpula, a área é do dono dos dados)" — não previu a área de outro membro.

**Teste que falha:**

```ts
it('não herda a área da vida de outro membro', async () => {
  const areaOfA = seedArea(ctxA.userId);
  const cupolaId = seedCupola(ctxA, [
    { ctx: ctxA, role: 'owner' },
    { ctx: ctxB, role: 'editor' },
  ]);
  const dream = dreams.create(ctxA, { title: 'Casa de pedra', cupolaId, lifeAreaId: areaOfA });
  const copy = await dreams.copyTo(ctxB, dream.id, null);
  expect(copy.lifeAreaId).toBeNull();
  // hoje: devolve o id da área de A
});
```

**Correção proposta:** só copiar a área quando `source.lifeAreaId` pertence ao dono dos dados do destino — no caso pessoal, quando `source.userId === ctx.userId` (a mesma condição que o código já usa para o destino de cúpula); senão `null`. Ajustar o texto de 2.12 para registrar a regra.

---

### R9-13 · A biblioteca não tem seleção nem "Pôr no quadro…" em lote

**Arquivos:** `apps/web/src/pages/dreams/dream-library.tsx:75` (só um `putDream` por vez) e `:372-419` (menu por cartão). As chaves `dreams.library.selectionLabel`, `selectionCount`, `clearSelection` existem em `packages/i18n/src/locales/pt-BR.ts:6242-6244` e **não são usadas em lugar nenhum**.

**Cenário que falha:** o contrato 7.6 pede "filtros no topo, grade de cartões (lista em 360 px), **seleção e 'Pôr no quadro…' em lote (até 50)**". Não há checkbox, barra de seleção nem diálogo em lote; só o menu de um sonho. As chaves mortas confirmam que a tela ficou pela metade.

**Correção proposta:** checkbox por cartão + barra com "N selecionados" e "Pôr no quadro…" (reusar o `PutOnBoardDialog` com uma lista de sonhos; o serviço já aceita um `addItem` por quadro — agrupar por escopo e limitar a 50, como o contrato pede), mais "Limpar seleção". Teste de tela com a `fake-api`: selecionar dois sonhos e conferir dois `POST /dreams/boards/:id/items`.

**Teste que falha:**

```tsx
it('a biblioteca deixa selecionar sonhos para pôr no quadro em lote', async () => {
  const api = new FakeApi();
  api.addDream('Casa de pedra');
  api.addDream('Aprender a velejar');
  api.install();
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <DreamLibraryPage />
      </MemoryRouter>
    </AppProviders>,
  );

  await screen.findByText('Casa de pedra');
  expect(screen.getAllByRole('checkbox')).toHaveLength(2);
  // hoje: nenhum checkbox — a seleção em lote da 7.6 não existe
});
```

---

### R9-14 · Faltam "Transformar em…" e "Ligar a…" nos cartões do quadro (e "Ligar a…" na biblioteca)

**Arquivos:** `apps/web/src/pages/dreams/board-mosaic.tsx:123-150` (menu do mosaico: abrir, mover, tirar, apagar) e `apps/web/src/pages/dreams/canvas/canvas-toolbar.tsx:8-51` (trazer, enviar, apagar, abrir); a biblioteca tem "Transformar em…" (`dream-library.tsx:390-396`) mas não "Ligar a…".

**Cenário que falha:** a tabela 7.2, linha 5, exige "menu 'Transformar em…' e 'Ligar a…' **no cartão** e no detalhe". No quadro, o cartão só abre o painel; transformar/ligar exige sair para o detalhe. Na biblioteca, "Ligar a…" também não aparece. A decisão está sem tela em dois lugares.

**Correção proposta:** um menu único de cartão (biblioteca, mosaico e canvas) com abrir, transformar, ligar, pôr no quadro, copiar, realizar (ou a sugestão, R9-04) e apagar — os diálogos (`TransformDialog`, `LinkDialog`) já existem e só precisam do `dreamId`.

**Teste que falha:**

```tsx
it('o menu do cartão do mosaico tem Transformar em… e Ligar a…', async () => {
  api.install();
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <BoardMosaic board={boardComUmSonho} />
      </MemoryRouter>
    </AppProviders>,
  );

  await user.click(screen.getByRole('button', { name: 'Ações de Casa de pedra' }));
  expect(await screen.findByRole('menuitem', { name: /Transformar em/ })).toBeVisible();
  expect(screen.getByRole('menuitem', { name: /Ligar a/ })).toBeVisible();
  // hoje: o menu só tem Abrir, Mover para…, Tirar do quadro e Apagar
});
```

---

### R9-15 · A queda do Openverse para a miniatura grande faz duas requisições na mesma janela de 1 s e não avisa a tela

**Arquivos:** `packages/domain/src/external/openverse.ts:167-178` (duas chamadas dentro de um único `limited(...)`, em `dream-images.ts:614-619`) e `apps/server/src/routes/dream-images.ts:100-111` (`imageResponse` descarta `content.fullSize`); `apps/web/src/pages/dreams/image-picker.tsx:164-169` baixa a imagem sem saber da queda.

**Cenário que falha:** um item do Openverse cuja `full_size=true` responde erro. O cliente faz `full_size=true` e, no mesmo segundo, `compressed=false` — as duas no mesmo slot da fila global de 1 pedido/s (2.11 e 6.8). O contrato também pede "a tela avisa 'imagem em resolução menor'": a rota não devolve o `fullSize` e a chave de i18n não existe, então a tela nunca avisa. É degradação silenciosa, e a fila do Openverse é a garantia de termos de uso.

**Teste que falha (reembalo):**

```ts
it('a queda para a miniatura grande respeita 1 pedido por segundo', async () => {
  const at: number[] = [];
  let calls = 0;
  const client = createOpenverseImageClient({
    fetch: async () => {
      at.push(Date.now());
      calls += 1;
      if (calls === 1) return new Response('erro', { status: 500 });
      return new Response(FAKE_PNG, { status: 200, headers: { 'content-type': 'image/png' } });
    },
  });
  const asset = await client.thumb(FAKE_OPENVERSE_BY, { fullSize: true });
  expect(asset.fullSize).toBe(false);
  expect(at[1]! - at[0]!).toBeGreaterThanOrEqual(1_000);
  // hoje: as duas chamadas saem juntas, no mesmo slot
});
```

**Correção proposta:** a queda vira **duas** passagens pela fila (`await limited(...)` para cada tentativa), e a rota devolve o fallback por cabeçalho (`X-Dream-Image-Full-Size: 0`) ou 200 com `Content-Location` menor; o seletor mostra o aviso da 2.11 quando recebe `0`. A frase nova da i18n entra em `dreamImage.picker.*`.

---

### R9-16 · `templates.test.ts` está vermelho desde que o modelo "Sonho" entrou

**Arquivo:** `apps/server/src/routes/templates.test.ts:106` e `:175` — esperam 7 embutidos e 8 com um próprio; hoje são 8 e 9 (o "Sonho" da fase 9). Os outros testes de modelos (`packages/domain/src/services/note-templates.test.ts`, `services.test.ts`) já foram atualizados para 8; este ficou para trás.

**Cenário que falha:** `npx vitest run apps/server/src/routes/templates.test.ts` → 2 testes falham (`toHaveLength(7)`/`toHaveLength(8)`). O critério de pronto 12 exige "testes e e2e verdes"; hoje a suíte não está.

**Correção proposta:** trocar para 8 e 9 (ou derivar de `list.items.filter((t) => t.builtin).length + 1`). É arquivo da pista C/fechamento, não da R.

---

## Baixa

### R9-17 · A capa trazida de Viagens e as fotos do app usam o arquivo original como miniatura

`packages/domain/src/services/dream-links.ts:762-775` (capa como `fileId` **e** `thumbFileId`) e `packages/domain/src/services/dream-images.ts:518-525` (`toAppPhoto` devolve `thumbFileId: row.fileId`). A 2.10 fixa o par 2 560 + 480 px; aqui a "miniatura" pode ter 2 560 px. Não quebra dado (os dois ids são válidos), mas a grade do seletor e o cartão do board carregam a original e o contrato do par fica furado. **Correção:** documentar a divergência no ADR (o servidor não tem redutor) ou reduzir a capa/thumb no mesmo caminho do navegador (`POST /dreams/images` já recebe `thumb`), no próximo "trocar imagem"; a capa do "Trazer de Viagens" pode ser copiada pelo par miniaturizado do front quando vier da galeria.

### R9-18 · `POST /dreams` sem `pageId` na criação

Não é furo de contrato (§5.1 só lista `pageId` no `PATCH`), mas o "Criar nota" do detalhe (`dream-detail.tsx:620-659`) faz `POST /pages` e depois `PATCH /dreams/:id`: se o segundo passo falhar, a nota fica órfã (o sonho não aponta para ela). **Correção:** aceitar `pageId` no `dreamCreateInputSchema` e criar o vínculo na mesma transação; ou, no front, apagar a página recém-criada quando o `PATCH` falhar. Severidade baixa por ser melhoria de atomicidade, não regra do dono.

### R9-19 · Duplicação: crédito, véu, horizonte e a ordem do mosaico existem duas (ou três) vezes

- `apps/web/src/pages/dreams/canvas/export-render.ts:39-89` reescreve `licenseLabel`/`creditText`/a lista do rodapé de `packages/domain/src/dreams/credit.ts:14-55` (que só é usado em teste — código morto na produção).
- `apps/web/src/pages/dreams/veil.tsx:22` reescreve `veilAlpha` de `packages/domain/src/dreams/contrast.ts:20` (também só em teste).
- `apps/web/src/pages/dreams/dream-format.tsx:74` reescreve `horizonLabel` de `packages/domain/src/dreams/horizon.ts:56` (idem).
- A ordem do mosaico aparece em `packages/domain/src/dreams/layout.ts:119` (`mosaicMove`, sem uso em produção), em `apps/web/src/pages/dreams/board-mosaic.tsx:99-113` (`beforeIdFor`) e no `splice` de `packages/domain/src/services/dream-boards.ts:1031-1040`.

O risco é divergir: são cópias literais hoje, mas nada garante que continuem iguais (o `creditText` do export, por exemplo, precisa conviver com o "Domínio público (CC0)" que a tela do detalhe escreve em outra chave); o `horizonLabel` do front não valida o horizonte. **Correção:** mover os módulos puros de 4.1 para `@cupula/contracts` (que já é compartilhado) e importar dos dois lados; apagar as cópias mortas do domínio ou usá-las. Baixa porque as regras hoje coincidem.

### R9-20 · Área livre e Início: panorâmica só no modo de leitura, pinça ausente e o cartão do dia não troca sozinho à meia-noite

- `apps/web/src/pages/dreams/canvas/board-canvas.tsx:177` — `draggable={readOnly}`: no computador editando, não há panorâmica (a 2.3 pede "panorâmica com o espaço ou dois dedos"); o zoom só responde a Ctrl+roda (`:96-105`), sem pinça.
- `apps/web/src/pages/home/today-dream.tsx:12` — `useDreamToday` sem `refetchInterval` nem timer de meia-noite: com a aba aberta a noite toda, o cartão só troca no próximo foco/remontagem, embora o servidor calcule pelo dia do fuso (4.2). A regra do servidor está certa; a tela não se atualiza na virada.

**Correção:** panorâmica com espaço/arrasto no modo edição e pinça via `touch`/wheel com `ctrlKey`; no cartão do dia, `refetchInterval` até a próxima meia-noite local (ou `refetchOnWindowFocus` já basta? o contrato fala em trocar à meia-noite, então agendar o refetch).

### R9-21 · O cursor da biblioteca por nome compara UTF-16, o SQL ordena por bytes

`packages/domain/src/services/dreams.ts:1680-1712` (`cursorStart`) usa `row.title > cursor.name`, mas o `orderBy` do `sort: 'name'` é `title asc` (colação BINARY do SQLite, compara UTF-8). Para títulos com emoji ou caracteres fora do BMP (ex.: "😀" vs "\uFFFD"), a ordem relativa difere e a página pode pular ou repetir um sonho. **Correção:** ou paginar no SQL com o mesmo par `(title, id) > (?, ?)`, ou comparar os títulos pelo buffer UTF-8 no `cursorStart` (`Buffer.compare`). Baixa por ser caso de borda, mas é exatamente o "cursor que pula ou repete" do checklist.

### R9-22 · O quadro não é lido em quatro consultas e a lista de lugares faz uma consulta por item

- `packages/domain/src/services/dream-boards.ts:312-340` (`detailOf`): quadro, itens, sonhos, tags do sonho, quadros do sonho, páginas, ligações e o progresso por tipo — ~8-10 idas ao banco, contra as quatro da 4.3/6.9 (quadro, itens, sonhos, ligações). Não é N+1, mas o teto de leitura do contrato não se cumpre e o M vai medir acima do previsto.
- `packages/domain/src/services/travel-places.ts:104-106` com `:174,194,428`: cada lugar da lista/globo chama `dreamRefOf` (uma consulta por lugar). O §5.5 pede `dream` em `GET /travel/places`, mas dá para ler em lote (uma consulta para todos os `target_id`), como o sonho faz.

**Correção:** no quadro, montar um `Dream` enxuto para o cartão (título, frase, status, horizonte, imagem, progresso) e deixar tags/quadros/páginas para o detalhe — a saída `DreamBoardDetail.dreams` precisa do schema inteiro, então o caminho é reduzir as consultas de `buildDreams` (tags e quadros em lote já são; páginas só quando houver `pageId`). Em lugares, trocar `dreamRefOf` por uma leitura em lote. Baixa (desempenho), mas entra no M.

### R9-23 · O contrato cita `GET /goals/life-wheel`; a rota real é `/api/v1/life-wheel`

`apps/server/src/routes/life-wheel.ts:20` — o `dreamCounts` foi acrescentado à rota existente (fase 4), não a `/goals/life-wheel` como dizem 2.16/5.5. O front usa a rota real (`apps/web/src/api/life-wheel.ts:8`) e o teste passa. **Correção:** corrigir a seção 5.5 do contrato (ou criar o alias, o que só duplicaria rota). Baixa, de documentação.

### R9-24 · O "Copiar para…" lista cúpulas em que a pessoa é `viewer`

`apps/web/src/pages/dreams/dream-detail.tsx:236-242` — todas as cúpulas não pessoais. Escolher uma delas chama `assertScopeEdit` e responde 403. **Correção:** filtrar por papel (`owner`/`editor`), como o `board-header` faz, e explicar no vazio.

### R9-25 · O rodapé de crédito da exportação inclui imagem que ficou fora do recorte

`apps/web/src/pages/dreams/canvas/export-run.ts:32-38` e `export-dialog.tsx:64-67` montam os créditos com **todos** os itens do quadro; o papel de parede pode recortar uma imagem do Openverse para fora e o PNG ainda sai com "Imagens: …" dela. A 2.15 fala em "algum item exportado". **Correção:** filtrar os itens por interseção com `config.rect` antes de montar o rodapé (o `boundsOf` já dá a caixa de cada item, mas o cálculo teria de considerar a rotação; uma interseção simples de AABB serve para o rodapé). Baixa.

---

## Pendências já relatadas em `_notas9.md` — classificação

| Pendência                                                      | Situação no HEAD                                                                            | Classificação                                               |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Cartão da biblioteca e do mosaico sem "Marcar como realizado?" | aberta                                                                                      | **achado, alta** — R9-04                                    |
| Capa trazida de Viagens sem miniatura reduzida                 | aberta (e vale também para as fotos do app)                                                 | **achado, baixa** — R9-17                                   |
| `POST /dreams` sem `pageId` na criação                         | aberta; não é furo de contrato                                                              | **melhoria, baixa** — R9-18                                 |
| Lembrete de revisitar só nasce dentro do horizonte de 30 dias  | aberta                                                                                      | **achado, média** — R9-07 (trimestral avisa ~30 dias antes) |
| `clearPendingForItem` imediato em `realize`/`unlink`/`dismiss` | **resolvido** (`dreams.ts:1176-1183`, `dream-links.ts:919,946`); falta no `remove` do sonho | o que resta é **achado, média** — R9-08                     |
| Ligações órfãs de meta/lugar ao apagar o alvo                  | **aberta** para meta e lugar (projeto e viagem corrigidos)                                  | **achado, média** — R9-05                                   |
| `impact`/`unrealize` contando ligação órfã                     | **resolvido**: `readDreamTargets` ignora alvo apagado                                       | não é achado                                                |
| `readTargets` duplicado em `dreams.ts`                         | **resolvido** (`dreams.ts:67` importa de `dream-links.ts`)                                  | não é achado                                                |
| `authorizeFile` sem as referências de sonho                    | **resolvido** para sonho, quadro e item; **aberta** para foto de viagem                     | o que resta é **achado, média** — R9-10                     |
| Filtro "em nenhum quadro"                                      | **resolvido** (`boardId=none` no contrato, no serviço e no front)                           | não é achado                                                |
| Erros de typecheck (`pages-content`, `activity.tsx`)           | **resolvidos** no diff                                                                      | não é achado                                                |
| `services.test.ts` desatualizado                               | **resolvido**; sobrou `templates.test.ts`                                                   | **achado, média** — R9-16                                   |

## Decisão → telas (tabela 7.2, conferida linha a linha)

Têm tela conforme pedido: 1 (diálogo e detalhe), 2, 3, 4, 6, 7, 8, 9, 10, 11 (protótipo), 14, 15, 16, 17, 18, 19, 20, 22, 23, 24, 26, 27, 28, 29 e 30. A 25 ("aviso no 'Pôr no quadro' de cúpula com foto pessoal") está parcialmente coberta: o diálogo só oferece quadros do mesmo escopo (`dream-detail.tsx:119-121`), então o aviso em si nunca aparece — vale registrar que a decisão foi resolvida por construção, não por aviso.

Faltam: **5** (transformar/ligar no cartão — R9-14), **21** (sugestão no cartão — R9-04) e, da 7.6, a **seleção e o "Pôr no quadro…" em lote** (R9-13).

## Regressões de fases anteriores

- **Metas, projetos, viagens e lugares:** a saída ganhou `dream` nos quatro (`goals.ts:899`, `projects.ts:742`, `travel-trips.ts:1191`, `travel-places.ts:104`); apagar projeto e viagem desliga a ligação e o desfazer religa (`entities.ts:1692-1695,1808` e `:1934-1937,1995`). **Metas e lugares ficaram de fora** (R9-05). Nenhuma escrita em sonho ao concluir meta/fechar projeto (a sugestão é lida na hora), como manda 4.7.
- **Notas:** menção pelo escopo (`dream-mentions.ts:84-106`), `attached.dreams` (`pages.ts:840-880`), versões restaurando a menção (`page-versions.ts:626`), modelo "Sonho" (`note-templates.ts`). Regressão nenhuma encontrada; o `POST /links` recusa `mentions` com sonho (`core.ts:203-208`).
- **Roda da vida:** `dreamCounts` na rota real e no contrato (`life-wheel.ts:42-52`, `life-wheel.ts` do contrato); conta só sonhos do dono dos dados, coerente com 2.14.
- **Sino:** tipos novos em `REMINDER_SOURCES`/`ITEM_TYPES` (`reminder-horizon.ts:103-117`), links certos (`reminders.ts:356-368`). Os furos são a limpeza (R9-08/R9-09) e o trimestral (R9-07).
- **Busca e Ctrl+K:** `stillVisible` para sonho e quadro (`search.ts:149-162`) e destinos na paleta (`command-menu.tsx:93-94`).
- **Exportação e backup:** as 4 tabelas entram no export/import (`vault.ts:248-251`), os oito campos de arquivo contam referência viva (`file-refs.ts:83-120`), a migração 0016 não cria quadro e tem os únicos/CHECKs do contrato.
- **Cúpula:** `dreams/access.ts` é porta única; a ligação pessoal (meta/lugar) é filtrada nas leituras (`dreams.ts:249-252`, `dream-links.ts:317-321,513`) e no sino (`reminder-horizon.ts:1410-1413`); o leitor não escreve (`boards`/`addItem` com `assertRole('editor')`, front desabilitando as ações). Não achei ligação pessoal vazando. O que achei é o contrário: membro removido continuando com aviso (R9-09) e foto de viagem inacessível (R9-10).

## Conferido e correto (para não reabrir)

- `clampGeometry` do domínio e do front limitam nas quatro faixas (teste A7); `layout_revision` sobe no `PUT`, no mosaico e no desfazer do mosaico, e 409 vence a revisão.
- O agrupamento de 60 s do `dream_board_layout` mantém o `beforeJson` do primeiro movimento e atualiza o `afterJson` (`dream-boards.ts:434-487`); o desfazer devolve a geometria de antes do grupo.
- `ensureMainRow` é idempotente e seguro para corrida (`INSERT … WHERE NOT EXISTS` + único parcial); `create` cai para não principal se perder a corrida.
- `dream_transform` desfaz sonho (status), ligação e alvo na mesma transação (`entities.ts:1069-1103`) — o defeito é a busca (R9-06), não a transação.
- `realizedSuggestion` é por membro (links pessoais filtrados), `suggestion_dismissed_at` impede o retorno, e `realize`/`dismiss`/`unlink` limpam a pendência.
- Cópia recifra de verdade no servidor (`dream-images.ts:621-650`), com dono novo e crédito copiado; o original fica privado.
- O repasse do Openverse exige `imageId` do cache do usuário (404 fora dele), host fixo, sem redirect, raster por magic bytes, `no-store`/`nosniff`/CSP sandbox; 429 → 502 `rate_limited`.
- Nenhum comentário novo nos arquivos da fase 9. O dono proíbe; não há `//`/`/*` acrescentado (só comentários anteriores à fase em `security.ts`, `pages-content.ts` e `note-templates`, já existentes).
- `LIMITS` conferidos: título 120, frase 280, "como foi" 1 000, quadro 80, item 280, crédito 200/2 048, busca 120, tags 20, ligações 10, lote 300, página 5/20 resultados, 15 MiB/1 MiB, 2 560/480/12 MP/4 096, coordenada 20 000, 40–4 000, 8 000 de exportação, 100 passos — todos no contrato e usados (as exceções de aplicação estão em R9-11).

## Comandos e resultados

Testes temporários fora do repositório (`%TEMP%\rev9`, com `node_modules` ligado ao do projeto por junction), contra o código do repositório:

```text
npx vitest run --root "%TEMP%\rev9" --config "%TEMP%\rev9\vitest.node.config.ts" verificacao-node
  → 16 testes: 14 falham (os achados A1–A6, A9–A14), 2 passam
     (A7 clamp e A8 mature; o A8 passa por causa da correção em voo da pista S em external/openverse.ts)

npx vitest run --root "%TEMP%\rev9" --config "%TEMP%\rev9\vitest.web.config.ts" verificacao-web
  → 4 testes: 4 falham (sugestão no cartão; seleção em lote; menu do cartão do mosaico; cupolaId no formulário)

npx vitest run apps/server/src/routes/templates.test.ts packages/domain/src/services/services.test.ts
  → templates.test.ts: 2 falham (7→8, 8→9); services.test.ts: passa
```

Não rodei `npm run build`, e2e nem `tsc`: não alterei código e a árvore de trabalho está em edição pelas pistas S e F7 (o typecheck acusaria o trabalho delas, não o HEAD). A única alteração desta pista é este markdown.

Números por severidade: **4 altos, 12 médios, 9 baixos**. Um deles (R9-16) é teste desatualizado, não código; os demais são código ou tela.
