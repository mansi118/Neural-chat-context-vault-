import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SkillsRegistry } from '../../src/orchestrator/skillsRegistry.js';

async function makeSkillsDir(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'skills-'));
  for (const [name, content] of Object.entries(files)) {
    await writeFile(join(dir, name), content, 'utf8');
  }
  return dir;
}

describe('SkillsRegistry', () => {
  it('loads skills with frontmatter and filters by intent', async () => {
    const dir = await makeSkillsDir({
      'a.skill.md': `---
name: a
when_to_load: chat, info_query
priority: 10
---
Body of A`,
      'b.skill.md': `---
name: b
when_to_load: task_request
priority: 90
---
Body of B`,
      'ignore.txt': 'not a skill',
    });
    const reg = new SkillsRegistry(dir);
    await reg.load();
    expect(reg.all().map((s) => s.name)).toEqual(['b', 'a']);
    expect(reg.loadFor('chat').map((s) => s.name)).toEqual(['a']);
    expect(reg.loadFor('task_request').map((s) => s.name)).toEqual(['b']);
    expect(reg.loadFor('feedback')).toEqual([]);
  });

  it('skips files without valid frontmatter', async () => {
    const dir = await makeSkillsDir({
      'broken.skill.md': 'no frontmatter here',
    });
    const reg = new SkillsRegistry(dir);
    await reg.load();
    expect(reg.all()).toEqual([]);
  });

  it('skips skills with no name', async () => {
    const dir = await makeSkillsDir({
      'noname.skill.md': `---
when_to_load: chat
---
Body`,
    });
    const reg = new SkillsRegistry(dir);
    await reg.load();
    expect(reg.all()).toEqual([]);
  });

  it('drops invalid intent labels but keeps the skill if any are valid', async () => {
    const dir = await makeSkillsDir({
      'mix.skill.md': `---
name: mix
when_to_load: chat, bogus_intent, info_query
priority: 50
---
Body`,
    });
    const reg = new SkillsRegistry(dir);
    await reg.load();
    expect(reg.all()).toHaveLength(1);
    expect(reg.loadFor('chat')).toHaveLength(1);
    expect(reg.loadFor('info_query')).toHaveLength(1);
  });
});
