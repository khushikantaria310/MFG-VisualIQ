#!/usr/bin/env node
/**
 * MFG VisualIQ task tracker.
 *
 * Canonical data lives in .planning/tasks.json.
 * Generated view lives in .planning/TASK-TRACKER.md.
 *
 * Usage:
 *   node scripts/task-tracker.mjs                # summary + ready tasks
 *   node scripts/task-tracker.mjs list           # full table
 *   node scripts/task-tracker.mjs ready          # tasks whose dependencies are done
 *   node scripts/task-tracker.mjs verify         # check status/dependency consistency
 *   node scripts/task-tracker.mjs done <ID> --evidence "PR #6" [--note "..."]
 *   node scripts/task-tracker.mjs sync           # regenerate .planning/TASK-TRACKER.md
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const jsonPath = resolve(repoRoot, '.planning/tasks.json');
const mdPath = resolve(repoRoot, '.planning/TASK-TRACKER.md');

const STATUS_LABELS = {
  done: '✅ Done',
  in_progress: '🟡 In progress',
  blocked: '⛔ Blocked',
  todo: '⬜ Not started',
};

function today() {
  return new Date().toISOString().slice(0, 10);
}

function load() {
  return JSON.parse(readFileSync(jsonPath, 'utf8'));
}

function save(data) {
  data.updated = today();
  writeFileSync(jsonPath, `${JSON.stringify(data, null, 2)}\n`);
}

function byId(data) {
  return new Map(data.tasks.map((task) => [task.id, task]));
}

function depsDone(task, map) {
  return task.deps.every((dep) => map.get(dep)?.status === 'done');
}

function readyTasks(data) {
  const map = byId(data);
  return data.tasks.filter((task) => task.status !== 'done' && depsDone(task, map));
}

function blockedTasks(data) {
  const map = byId(data);
  return data.tasks.filter((task) => task.status !== 'done' && !depsDone(task, map));
}

function depsLabel(deps) {
  if (deps.length === 0) return '—';
  if (deps.length > 8) return 'all';
  return deps.join(', ');
}

function summaryLines(data) {
  const counts = { done: 0, in_progress: 0, blocked: 0, todo: 0 };
  for (const task of data.tasks) counts[task.status] = (counts[task.status] ?? 0) + 1;
  const total = data.tasks.length;
  return [
    `Progress: **${counts.done}/${total} done**` +
      (counts.in_progress ? ` · ${counts.in_progress} in progress` : '') +
      (counts.blocked ? ` · ${counts.blocked} blocked` : '') +
      (counts.todo ? ` · ${counts.todo} not started` : ''),
  ];
}

function generateMarkdown(data) {
  const lines = [];
  lines.push('# MFG VisualIQ — Task Tracker');
  lines.push('');
  lines.push(`**Last updated:** ${data.updated}  `);
  lines.push(`**Source of truth:** \`.planning/tasks.json\` (edit via \`node scripts/task-tracker.mjs done <ID> --evidence "PR #N"\`)  `);
  lines.push(`**Plan:** \`.planning/PR-PLAN.md\` · **Integration sequence:** \`.planning/PR-PLAN.md#integration-sequence\``);
  lines.push('');
  lines.push(...summaryLines(data));
  lines.push('');
  lines.push('## Status legend');
  lines.push('');
  lines.push('| Value | Meaning |');
  lines.push('|---|---|');
  for (const [key, label] of Object.entries(STATUS_LABELS)) lines.push(`| ${label} | \`${key}\` |`);
  lines.push('');
  lines.push('## Next up (all dependencies done)');
  lines.push('');
  const ready = readyTasks(data);
  if (ready.length === 0) {
    lines.push('_No tasks ready._');
  } else {
    for (const task of ready) {
      lines.push(`- **${task.id}** — ${task.title} (${task.owner})${task.note ? ` · ${task.note}` : ''}`);
    }
  }
  lines.push('');
  lines.push('## All tasks');
  lines.push('');
  lines.push('| Done | Task | Description | Owner | Depends on | Status | Evidence | Notes |');
  lines.push('|---|---|---|---|---|---|---|---|');
  for (const task of data.tasks) {
    const box = task.status === 'done' ? '[x]' : '[ ]';
    lines.push(
      `| ${box} | **${task.id}** | ${task.title} | ${task.owner} | ${depsLabel(task.deps)} | ${STATUS_LABELS[task.status]} | ${task.evidence || '—'} | ${task.note || ''} |`,
    );
  }
  lines.push('');
  lines.push('## How to mark a task done');
  lines.push('');
  lines.push('1. Confirm the task PR is **merged into `main`** and its verification evidence is recorded.');
  lines.push('2. Mark it done: `node scripts/task-tracker.mjs done <ID> --evidence "PR #<n>" [--note "..."]`.');
  lines.push('3. This updates `.planning/tasks.json` and regenerates this file.');
  lines.push('4. Update `.planning/STATE.md` (current phase, next actions) per the verification policy.');
  lines.push('5. Commit both files (and the script output) on the owner branch/PR.');
  lines.push('');
  lines.push('Rules: only merged, verified work is `done`; planned, simulated, mocked, or inherited behavior stays `todo`.');
  lines.push('');
  return lines.join('\n');
}

function sync(data) {
  writeFileSync(mdPath, generateMarkdown(data));
}

function verify(data) {
  const map = byId(data);
  const problems = [];
  for (const task of data.tasks) {
    if (!STATUS_LABELS[task.status]) problems.push(`${task.id}: unknown status '${task.status}'`);
    if (task.status === 'done' && !task.evidence) problems.push(`${task.id}: done without evidence`);
    for (const dep of task.deps) {
      if (!map.has(dep)) problems.push(`${task.id}: unknown dependency '${dep}'`);
    }
    if (task.status === 'done') {
      const missing = task.deps.filter((dep) => map.get(dep)?.status !== 'done');
      if (missing.length) problems.push(`${task.id}: marked done but dependencies not done: ${missing.join(', ')}`);
    }
  }
  return problems;
}

const [command = 'summary', ...args] = process.argv.slice(2);

if (command === 'done') {
  const id = args[0];
  if (!id) {
    console.error('Usage: node scripts/task-tracker.mjs done <ID> --evidence "PR #N" [--note "..."]');
    process.exit(1);
  }
  const data = load();
  const map = byId(data);
  const task = map.get(id);
  if (!task) {
    console.error(`Unknown task '${id}'`);
    process.exit(1);
  }
  const missing = task.deps.filter((dep) => map.get(dep)?.status !== 'done');
  if (missing.length) {
    console.error(`Cannot mark ${id} done; dependencies not done: ${missing.join(', ')}`);
    process.exit(1);
  }
  const evidenceIndex = args.indexOf('--evidence');
  const noteIndex = args.indexOf('--note');
  const evidence = evidenceIndex >= 0 ? args[evidenceIndex + 1] : args[1];
  if (!evidence) {
    console.error('Evidence is required, e.g. --evidence "PR #6"');
    process.exit(1);
  }
  task.status = 'done';
  task.evidence = evidence;
  if (noteIndex >= 0 && args[noteIndex + 1]) task.note = args[noteIndex + 1];
  save(data);
  sync(data);
  console.log(`Marked ${id} done (${evidence}).`);
  process.exit(0);
}

if (command === 'list') {
  const data = load();
  console.log(generateMarkdown(data));
  process.exit(0);
}

if (command === 'ready') {
  for (const task of readyTasks(load())) {
    console.log(`${task.id} (${task.owner}) — ${task.title}`);
  }
  process.exit(0);
}

if (command === 'verify') {
  const problems = verify(load());
  if (problems.length === 0) {
    console.log('Task tracker OK.');
    process.exit(0);
  }
  for (const problem of problems) console.error(problem);
  process.exit(1);
}

if (command === 'sync') {
  sync(load());
  console.log('Regenerated .planning/TASK-TRACKER.md');
  process.exit(0);
}

// default: summary
const data = load();
console.log(summaryLines(data).join('\n'));
console.log('');
console.log(`Next up: ${readyTasks(data).map((task) => task.id).join(', ') || '—'}`);
console.log(`Blocked: ${blockedTasks(data).map((task) => task.id).join(', ') || '—'}`);
