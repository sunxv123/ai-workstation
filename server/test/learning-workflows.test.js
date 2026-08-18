const { after, beforeEach, describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'workstation-learning-workflows-'));
process.env.WORKSTATION_DATA_DIR = TEST_DIR;

const workflows = require('../workflows');
const learning = require('../learning');
const SUGGESTIONS_FILE = path.join(TEST_DIR, 'suggestions.json');
const originalFetch = global.fetch;
const originalMethods = {
  getDefinition: workflows.getDefinition,
  deployDefinition: workflows.deployDefinition,
  saveDefinition: workflows.saveDefinition
};

function seedSuggestion() {
  fs.writeFileSync(
    SUGGESTIONS_FILE,
    JSON.stringify([
      {
        id: 'suggestion-1',
        type: 'quicklaunch',
        name: 'Editor',
        action: '一键启动 Editor',
        status: 'pending',
        createdAt: '2026-08-18T00:00:00.000Z'
      }
    ]),
    'utf8'
  );
}

after(() => {
  global.fetch = originalFetch;
  Object.assign(workflows, originalMethods);
  fs.rmSync(TEST_DIR, { recursive: true, force: true });
  delete process.env.WORKSTATION_DATA_DIR;
});

beforeEach(() => {
  seedSuggestion();
  global.fetch = async () => ({ ok: true, status: 204 });
  Object.assign(workflows, originalMethods);
});

describe('learning workflow persistence', () => {
  test('deploys a generated quick-launch flow through the abstraction', async () => {
    let deployed;
    workflows.getDefinition = () => [];
    workflows.deployDefinition = async (definition) => {
      deployed = definition;
      return { ok: true };
    };

    const result = await learning.approveSuggestion('suggestion-1');

    assert.strictEqual(result.ok, true);
    assert.strictEqual(result.deploy.deployed, true);
    assert.ok(deployed.some((node) => node.type === 'tab' && node.label === '一键启动 Editor'));
    assert.ok(deployed.some((node) => node.type === 'inject'));
  });

  test('uses the abstraction persistence fallback when live deployment fails', async () => {
    let saved;
    workflows.getDefinition = () => [];
    workflows.deployDefinition = async () => {
      throw new Error('offline');
    };
    workflows.saveDefinition = (definition) => {
      saved = definition;
    };

    const result = await learning.approveSuggestion('suggestion-1');

    assert.strictEqual(result.ok, true);
    assert.strictEqual(result.deploy.warn, true);
    assert.ok(saved.some((node) => node.type === 'tab' && node.label === '一键启动 Editor'));
  });
});
