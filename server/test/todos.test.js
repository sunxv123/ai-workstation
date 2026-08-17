const { after, beforeEach, describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'workstation-todos-'));
const TODOS_FILE = path.join(TEST_DIR, 'todos.json');
process.env.WORKSTATION_DATA_DIR = TEST_DIR;

const todos = require('../todos');

function readTodos() {
  return JSON.parse(fs.readFileSync(TODOS_FILE, 'utf8'));
}

after(() => {
  fs.rmSync(TEST_DIR, { recursive: true, force: true });
  delete process.env.WORKSTATION_DATA_DIR;
});

beforeEach(() => {
  fs.rmSync(TODOS_FILE, { force: true });
});

describe('nextOccurrence', () => {
  test('daily excludes the starting date by default', () => {
    const next = todos.nextOccurrence('daily', null, new Date(2026, 0, 15));

    assert.strictEqual(todos.dateOnly(next), '2026-01-16');
  });

  test('daily includes the starting date when requested', () => {
    const next = todos.nextOccurrence('daily', null, new Date(2026, 0, 15), { includeToday: true });

    assert.strictEqual(todos.dateOnly(next), '2026-01-15');
  });

  test('weekly advances to the next matching weekday', () => {
    const next = todos.nextOccurrence('weekly', { weekday: 3 }, new Date(2026, 0, 12));

    assert.strictEqual(todos.dateOnly(next), '2026-01-14');
  });

  test('weekly skips a matching starting weekday when today is excluded', () => {
    const next = todos.nextOccurrence('weekly', { weekday: 3 }, new Date(2026, 0, 14));

    assert.strictEqual(todos.dateOnly(next), '2026-01-21');
  });

  test('monthly clamps a requested day to February month end', () => {
    const next = todos.nextOccurrence('monthly', { dayOfMonth: 31 }, new Date(2026, 1, 1), {
      includeToday: true
    });

    assert.strictEqual(todos.dateOnly(next), '2026-02-28');
  });

  test('monthly advances before clamping when this month occurrence has passed', () => {
    const next = todos.nextOccurrence('monthly', { dayOfMonth: 31 }, new Date(2026, 3, 30));

    assert.strictEqual(todos.dateOnly(next), '2026-05-31');
  });

  test('yearly preserves February 29 in a leap year', () => {
    const next = todos.nextOccurrence('yearly', { monthDay: { month: 2, day: 29 } }, new Date(2028, 0, 1), {
      includeToday: true
    });

    assert.strictEqual(todos.dateOnly(next), '2028-02-29');
  });

  test('yearly clamps February 29 in a non-leap year', () => {
    const next = todos.nextOccurrence('yearly', { monthDay: { month: 2, day: 29 } }, new Date(2027, 0, 1), {
      includeToday: true
    });

    assert.strictEqual(todos.dateOnly(next), '2027-02-28');
  });
});

describe('todo ordering', () => {
  test('sorts incomplete urgent and high-priority work before completed work', () => {
    const input = [
      { id: 'done', done: true, urgent: true, priority: 'high', nextDue: '2026-01-01' },
      { id: 'normal', done: false, urgent: false, priority: 'medium', nextDue: '2026-01-01' },
      { id: 'urgent', done: false, urgent: true, priority: 'low', nextDue: '2026-01-01' },
      { id: 'high', done: false, urgent: false, priority: 'high', nextDue: '2026-02-01' }
    ];

    assert.deepStrictEqual(
      input.sort(todos.sortTodos).map((item) => item.id),
      ['urgent', 'high', 'normal', 'done']
    );
  });

  test('preserves insertion order when all sort keys are equal', () => {
    const common = {
      done: false,
      urgent: false,
      priority: 'medium',
      nextDue: '2026-01-01',
      createdAt: '2026-01-01T00:00:00.000Z'
    };
    const input = [
      { id: 'first', ...common },
      { id: 'second', ...common },
      { id: 'third', ...common }
    ];

    assert.deepStrictEqual(
      input.sort(todos.sortTodos).map((item) => item.id),
      ['first', 'second', 'third']
    );
  });
});

describe('todo persistence', () => {
  test('adds a normalized todo under the configured data root', () => {
    const item = todos.addTodo('ship release', {
      priority: 'high',
      urgent: true,
      source: 'test',
      nextDue: '2026-08-20'
    });

    assert.deepStrictEqual(readTodos(), [item]);
    assert.strictEqual(item.done, false);
    assert.strictEqual(item.priority, 'high');
    assert.strictEqual(item.urgent, true);
    assert.strictEqual(item.nextDue, '2026-08-20');
  });

  test('toggle persists completion and clears doneAt when reopened', () => {
    const item = todos.addTodo('toggle me');

    const completed = todos.toggleTodo(item.id);
    assert.strictEqual(completed.done, true);
    assert.match(completed.doneAt, /^\d{4}-\d{2}-\d{2}T/);

    const reopened = todos.toggleTodo(item.id);
    assert.strictEqual(reopened.done, false);
    assert.strictEqual(reopened.doneAt, null);
    assert.strictEqual(readTodos()[0].doneAt, null);
  });

  test('deletes only the requested todo', () => {
    const first = todos.addTodo('first');
    const second = todos.addTodo('second');

    assert.strictEqual(todos.deleteTodo(first.id), true);
    assert.strictEqual(todos.deleteTodo('missing'), false);
    assert.deepStrictEqual(
      readTodos().map((item) => item.id),
      [second.id]
    );
  });

  test('generates pending suggestions once and ignores non-pending entries', () => {
    const suggestions = [
      { id: 's1', status: 'pending', action: 'review report' },
      { id: 's2', status: 'done', action: 'ignore me' }
    ];

    assert.strictEqual(todos.generateFromSuggestions(suggestions), 1);
    assert.strictEqual(todos.generateFromSuggestions(suggestions), 0);
    assert.deepStrictEqual(
      readTodos().map((item) => item.text),
      ['review report']
    );
  });
});
