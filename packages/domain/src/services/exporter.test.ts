import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { EXPORT_DATA_FILE, exportDataSchema } from './exporter.ts';
import { cleanup, openVault } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';

let env: OpenVault | undefined;

afterEach(() => {
  cleanup();
  env = undefined;
});

describe('exportação das tabelas de projeto (fase 6, I10)', () => {
  it('leva cúpulas, status, projetos, marcos e áreas por membro', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const { cupolas, lifeAreas, projects, exporter } = env.vault.services;

    const cupola = cupolas.create(ctx, { name: 'Casa' });
    const area = lifeAreas.create(ctx, { name: 'Reforma' });
    const project = projects.create(ctx, {
      cupolaId: cupola.id,
      name: 'Reforma da cozinha',
      description: 'Trocar o piso e a bancada',
      palette: 'amber',
      dueDay: '2027-03-20',
      lifeAreaId: area.id,
    });
    const milestone = projects.addMilestone(ctx, project.id, {
      title: 'Demolição',
      day: '2027-02-05',
    });

    const exported = await exporter.exportAll(ctx);
    const data = exportDataSchema.parse(
      JSON.parse(readFileSync(path.join(exported.path, EXPORT_DATA_FILE), 'utf8')),
    );

    const ids = (table: string): (string | number | null)[] =>
      (data.tables[table] ?? []).map((row) => row['id'] ?? null);
    expect(ids('cupolas')).toContain(cupola.id);
    expect(
      data.tables['cupola_members']?.some(
        (row) => row['cupola_id'] === cupola.id && row['role'] === 'owner',
      ),
    ).toBe(true);
    expect(
      (data.tables['project_statuses'] ?? []).filter((row) => row['cupola_id'] === cupola.id),
    ).toHaveLength(6);
    expect(ids('projects')).toContain(project.id);
    expect(ids('project_milestones')).toContain(milestone.id);
    expect(data.tables['project_member_areas']).toEqual([
      expect.objectContaining({ project_id: project.id, life_area_id: area.id }),
    ]);
    expect(data.tables['projects']?.[0]).toMatchObject({
      name: 'Reforma da cozinha',
      remind_enabled: 1,
      closed_at: null,
    });
  });
});
