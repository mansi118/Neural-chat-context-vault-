import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { intentLabelSchema, type IntentLabel, type SkillFragment } from '../shared/types.js';

interface ParsedSkill {
  name: string;
  whenToLoad: IntentLabel[];
  priority: number;
  systemFragment: string;
}

const FRONTMATTER = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/;

export class SkillsRegistry {
  private skills: ParsedSkill[] = [];

  constructor(private readonly skillsDir: string) {}

  async load(): Promise<void> {
    const files = await readdir(this.skillsDir);
    const parsed: ParsedSkill[] = [];
    for (const file of files) {
      if (!file.endsWith('.skill.md')) continue;
      const raw = await readFile(join(this.skillsDir, file), 'utf8');
      const skill = parseSkill(raw);
      if (skill) parsed.push(skill);
    }
    this.skills = parsed.sort((a, b) => b.priority - a.priority);
  }

  loadFor(intent: IntentLabel): SkillFragment[] {
    return this.skills
      .filter((s) => s.whenToLoad.includes(intent))
      .map(toFragment);
  }

  all(): SkillFragment[] {
    return this.skills.map(toFragment);
  }
}

function toFragment(s: ParsedSkill): SkillFragment {
  return {
    name: s.name,
    whenToLoad: s.whenToLoad,
    priority: s.priority,
    systemFragment: s.systemFragment,
  };
}

function parseSkill(raw: string): ParsedSkill | null {
  const match = raw.match(FRONTMATTER);
  if (!match) return null;
  const fm = parseFrontmatter(match[1] ?? '');
  if (!fm.name) return null;
  const whenToLoad: IntentLabel[] = [];
  const labels = (fm.when_to_load ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const label of labels) {
    const result = intentLabelSchema.safeParse(label);
    if (result.success) whenToLoad.push(result.data);
  }
  const priority = Number(fm.priority ?? 50);
  return {
    name: fm.name,
    whenToLoad,
    priority: Number.isFinite(priority) ? priority : 50,
    systemFragment: (match[2] ?? '').trim(),
  };
}

function parseFrontmatter(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (key) out[key] = value;
  }
  return out;
}
