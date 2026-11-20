import { afterEach, describe, expect, it } from 'vitest';
import { newId, users } from '@cupula/db';
import { DEFAULT_TIME_ZONE, formatDay } from '../calendar-time.ts';
import { userCtx } from '../ctx.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';

/**
 * Área da vida ligando hábito, meta e Roda (contrato da fase 4, seções 2.7 e 4.5, teste I7).
 *
 * Apagar uma área **não** apaga hábito nem meta: os dois ficam "sem área", na mesma transação.
 * A Roda da Vida continua com o histórico e o nome da área excluída logicamente. O desfazer
 * devolve a área e os vínculos.
 */

let env: OpenVault | undefined;

afterEach(() => {
  cleanup();
  env = undefined;
});

function at(): { today: string; month: string } {
  if (env === undefined) throw new Error('cofre ausente');
  const today = formatDay(env.clock.now(), DEFAULT_TIME_ZONE);
  return { today, month: today.slice(0, 7) };
}

describe('área da vida: excluir desliga hábito e meta (I7)', () => {
  it('zera o life_area_id na mesma transação e desfazer devolve os vínculos', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const { activity, goals, habits, lifeAreas, lifeWheel } = env.vault.services;
    const { today, month } = at();

    const area = lifeAreas.create(ctx, { name: 'Casa' });
    // Um hábito e uma meta em outra área: a exclusão de "Casa" não pode alcançá-los.
    const otherArea = lifeAreas.list(ctx).items[0];
    if (otherArea === undefined) throw new Error('faltaram as áreas padrão');
    const untouchedHabit = habits.create(ctx, {
      title: 'Escovar os dentes',
      lifeAreaId: otherArea.id,
      kind: 'check',
      frequency: 'daily',
      startDay: today,
    });
    const untouchedGoal = goals.create(ctx, {
      title: 'Terminar o curso',
      lifeAreaId: otherArea.id,
      kind: 'boolean',
      startDay: today,
    });

    const habit = habits.create(ctx, {
      title: 'Regar as plantas',
      lifeAreaId: area.id,
      kind: 'check',
      frequency: 'daily',
      startDay: today,
    });
    const goal = goals.create(ctx, {
      title: 'Organizar a casa',
      lifeAreaId: area.id,
      kind: 'boolean',
      startDay: today,
    });
    lifeWheel.save(ctx, month, {
      scores: [
        { lifeAreaId: area.id, score: 7, note: 'Começando' },
        { lifeAreaId: otherArea.id, score: 8 },
      ],
    });

    lifeAreas.delete(ctx, area.id);

    // Hábito e meta continuam existindo, agora sem área.
    expect(habits.get(ctx, habit.id)).toMatchObject({ id: habit.id, lifeAreaId: null });
    expect(goals.get(ctx, goal.id)).toMatchObject({ id: goal.id, lifeAreaId: null });
    // A revisão sobe na mesma escrita (REV-4-10): o formulário aberto vê 409 em vez de
    // reenviar a área morta e receber 404.
    expect(habits.get(ctx, habit.id).revision).toBe(habit.revision + 1);
    expect(goals.get(ctx, goal.id).revision).toBe(goal.revision + 1);
    expect(habits.get(ctx, untouchedHabit.id).lifeAreaId).toBe(otherArea.id);
    expect(goals.get(ctx, untouchedGoal.id).lifeAreaId).toBe(otherArea.id);
    expect(lifeAreas.list(ctx).items.map((item) => item.id)).not.toContain(area.id);

    // A Roda não perde a nota nem o nome da área excluída logicamente (2.7).
    expect(lifeWheel.get(ctx, month).scores).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ lifeAreaId: area.id, lifeAreaName: 'Casa', score: 7 }),
      ]),
    );

    // Uma entrada só, com o retrato do antes (os dois ids que apontavam para a área).
    const entry = activity
      .list(ctx, { limit: 20, entityType: 'life_area_delete', entityId: area.id })
      .items.at(0);
    expect(entry).toMatchObject({ action: 'delete', undoable: true });
    expect(entry?.before).toMatchObject({
      areaId: area.id,
      habitIds: [habit.id],
      goalIds: [goal.id],
      deleted: false,
    });
    expect(entry?.after).toMatchObject({
      areaId: area.id,
      habitIds: [],
      goalIds: [],
      deleted: true,
    });

    activity.undo(ctx, entry?.id ?? '');

    expect(lifeAreas.list(ctx).items.map((item) => item.id)).toContain(area.id);
    expect(habits.get(ctx, habit.id).lifeAreaId).toBe(area.id);
    expect(goals.get(ctx, goal.id).lifeAreaId).toBe(area.id);
    // Religar também é mudança de vínculo: a revisão sobe de novo.
    expect(habits.get(ctx, habit.id).revision).toBe(habit.revision + 2);
    expect(goals.get(ctx, goal.id).revision).toBe(goal.revision + 2);
    expect(habits.get(ctx, untouchedHabit.id).lifeAreaId).toBe(otherArea.id);
    // O histórico da Roda segue o mesmo, em qualquer ordem de restauração.
    expect(lifeWheel.get(ctx, month).scores).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ lifeAreaId: area.id, lifeAreaName: 'Casa', score: 7 }),
      ]),
    );
  });

  it('desfazer não sobrescreve a área escolhida depois da exclusão', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const { activity, goals, habits, lifeAreas } = env.vault.services;
    const { today } = at();

    const area = lifeAreas.create(ctx, { name: 'Casa' });
    const otherArea = lifeAreas.list(ctx).items.find((item) => item.id !== area.id);
    if (otherArea === undefined) throw new Error('faltaram as áreas padrão');
    const habit = habits.create(ctx, {
      title: 'Regar as plantas',
      lifeAreaId: area.id,
      kind: 'check',
      frequency: 'daily',
      startDay: today,
    });
    const goal = goals.create(ctx, {
      title: 'Organizar a casa',
      lifeAreaId: area.id,
      kind: 'boolean',
      startDay: today,
    });

    lifeAreas.delete(ctx, area.id);
    // Depois da exclusão, o hábito e a meta ganham outra área (com a revisão que a exclusão
    // subiu, REV-4-10).
    const habitAfterDelete = habits.get(ctx, habit.id);
    const goalAfterDelete = goals.get(ctx, goal.id);
    habits.update(ctx, habit.id, {
      baseRevision: habitAfterDelete.revision,
      lifeAreaId: otherArea.id,
    });
    goals.update(ctx, goal.id, {
      baseRevision: goalAfterDelete.revision,
      lifeAreaId: otherArea.id,
    });

    const entry = activity
      .list(ctx, { limit: 20, entityType: 'life_area_delete', entityId: area.id })
      .items.at(0);
    activity.undo(ctx, entry?.id ?? '');

    // A área volta, mas a escolha nova continua valendo.
    expect(lifeAreas.list(ctx).items.map((item) => item.id)).toContain(area.id);
    expect(habits.get(ctx, habit.id).lifeAreaId).toBe(otherArea.id);
    expect(goals.get(ctx, goal.id).lifeAreaId).toBe(otherArea.id);
  });

  it('área sem hábito nem meta volta vazia no desfazer', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const { activity, lifeAreas } = env.vault.services;
    const area = lifeAreas.create(ctx, { name: 'Temporária' });

    lifeAreas.delete(ctx, area.id);
    expect(lifeAreas.list(ctx).items.map((item) => item.id)).not.toContain(area.id);

    const entry = activity
      .list(ctx, { limit: 20, entityType: 'life_area_delete', entityId: area.id })
      .items.at(0);
    activity.undo(ctx, entry?.id ?? '');
    expect(lifeAreas.list(ctx).items.map((item) => item.id)).toContain(area.id);
  });
});

describe('área da vida do projeto é de cada membro (fase 6, 2.2 e I7)', () => {
  it('apagar a área limpa só as associações daquela pessoa e o desfazer devolve', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const { activity, cupolas, lifeAreas, projects } = env.vault.services;

    // Membro sintético no mesmo banco, sem sessão (2.1 e 6.7).
    const handle = await rawHandle(env.dataDir);
    try {
      const memberId = newId();
      const now = env.clock.now();
      handle.db
        .insert(users)
        .values({ id: memberId, displayName: 'Membro', createdAt: now, updatedAt: now })
        .run();
      const memberCtx = userCtx(memberId, 'req-teste', env.clock.now);

      const area = lifeAreas.create(ctx, { name: 'Casa' });
      const space = cupolas.create(ctx, { name: 'Família' });
      cupolas.addMember(ctx, space.id, memberId, 'editor');
      const project = projects.create(ctx, {
        cupolaId: space.id,
        name: 'Reforma da cozinha',
        palette: 'amber',
      });
      projects.setArea(ctx, project.id, area.id);
      const memberArea = lifeAreas.create(memberCtx, { name: 'Minha casa' });
      projects.setArea(memberCtx, project.id, memberArea.id);

      // Cada um vê a própria área, nunca a do outro (2.2).
      expect(projects.get(ctx, project.id).lifeAreaId).toBe(area.id);
      expect(projects.get(memberCtx, project.id).lifeAreaId).toBe(memberArea.id);

      lifeAreas.delete(ctx, area.id);

      // A linha do dono sumiu; a do membro continua apontando para a área dele.
      expect(projects.get(ctx, project.id).lifeAreaId).toBeNull();
      expect(projects.get(memberCtx, project.id).lifeAreaId).toBe(memberArea.id);

      const entry = activity
        .list(ctx, { limit: 20, entityType: 'life_area_delete', entityId: area.id })
        .items.at(0);
      expect(entry?.before).toMatchObject({
        areaId: area.id,
        projectAreas: [{ projectId: project.id, lifeAreaId: area.id }],
      });
      expect(entry?.after).toMatchObject({ areaId: area.id, projectAreas: [] });

      activity.undo(ctx, entry?.id ?? '');

      expect(projects.get(ctx, project.id).lifeAreaId).toBe(area.id);
      expect(projects.get(memberCtx, project.id).lifeAreaId).toBe(memberArea.id);
    } finally {
      handle.close();
    }
  });

  it('o retrato ignora a associação de projeto apagado e o desfazer não a ressuscita', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const { activity, cupolas, lifeAreas, projects } = env.vault.services;
    const handle = await rawHandle(env.dataDir);
    try {
      const area = lifeAreas.create(ctx, { name: 'Casa' });
      const space = cupolas.create(ctx, { name: 'Família' });
      const alive = projects.create(ctx, {
        cupolaId: space.id,
        name: 'Reforma viva',
        palette: 'amber',
      });
      const doomed = projects.create(ctx, {
        cupolaId: space.id,
        name: 'Reforma apagada',
        palette: 'blue',
      });
      projects.setArea(ctx, alive.id, area.id);
      projects.setArea(ctx, doomed.id, area.id);
      projects.remove(ctx, doomed.id);

      lifeAreas.delete(ctx, area.id);
      const entry = activity
        .list(ctx, { limit: 20, entityType: 'life_area_delete', entityId: area.id })
        .items.at(0);
      expect(entry?.before).toMatchObject({
        areaId: area.id,
        projectAreas: [{ projectId: alive.id, lifeAreaId: area.id }],
      });

      activity.undo(ctx, entry?.id ?? '');
      expect(projects.get(ctx, alive.id).lifeAreaId).toBe(area.id);
    } finally {
      handle.close();
    }
  });
});
