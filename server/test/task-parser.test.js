const { after, describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'workstation-task-parser-'));
process.env.WORKSTATION_DATA_DIR = TEST_DIR;

const chat = require('../chat');
const { parseMessage, ruleBasedParse } = require('../task-parser');

after(() => {
  fs.rmSync(TEST_DIR, { recursive: true, force: true });
  delete process.env.WORKSTATION_DATA_DIR;
});

function message(text) {
  return { text, channel: 'test', senderName: 'tester' };
}

describe('rule-based task parsing', () => {
  test('uses the supplied date for today', () => {
    const result = ruleBasedParse('今天完成发布检查', { today: '2026-08-18' });

    assert.strictEqual(result.isTask, true);
    assert.strictEqual(result.deadline, '2026-08-18');
  });

  test('uses the supplied date for tomorrow across a month boundary', () => {
    const result = ruleBasedParse('明天提交月报', { today: '2026-08-31' });

    assert.strictEqual(result.deadline, '2026-09-01');
  });

  test('resolves next Monday from the supplied date', () => {
    const result = ruleBasedParse('下周一安排评审', { today: '2026-08-18' });

    assert.strictEqual(result.deadline, '2026-08-24');
  });

  test('extracts an absolute Chinese date using the supplied year', () => {
    const result = ruleBasedParse('9月3日提交材料', { today: '2026-08-18' });

    assert.strictEqual(result.deadline, '2026-09-03');
  });

  test('extracts an assignee and urgent priority', () => {
    const result = ruleBasedParse('@张三 马上修复登录问题', { today: '2026-08-18' });

    assert.strictEqual(result.assignee, '张三');
    assert.strictEqual(result.priority, 'high');
    assert.strictEqual(result.isTask, true);
  });

  test('returns a low-confidence non-task for ordinary conversation', () => {
    const result = ruleBasedParse('早上好，今天天气不错', { today: '2026-08-18' });

    assert.strictEqual(result.isTask, false);
    assert.ok(result.confidence <= 0.5);
  });
});

describe('parseMessage fallback', () => {
  test('passes the supplied date to the rule fallback when no API key is configured', async (t) => {
    const originalGetActiveKey = chat.getActiveKey;
    chat.getActiveKey = () => '';
    t.after(() => {
      chat.getActiveKey = originalGetActiveKey;
    });

    const result = await parseMessage(message('明天提交测试报告'), { today: '2026-12-31' });

    assert.strictEqual(result.deadline, '2027-01-01');
  });

  test('falls back to rules when the LLM returns malformed JSON', async (t) => {
    const originalGetActiveKey = chat.getActiveKey;
    const originalChat = chat.chat;
    const originalConsoleError = console.error;
    chat.getActiveKey = () => 'configured-key';
    chat.chat = async () => 'not-json';
    console.error = () => {};
    t.after(() => {
      chat.getActiveKey = originalGetActiveKey;
      chat.chat = originalChat;
      console.error = originalConsoleError;
    });

    const result = await parseMessage(message('@李四 明天修复接口'), { today: '2026-12-31' });

    assert.strictEqual(result.isTask, true);
    assert.strictEqual(result.assignee, '李四');
    assert.strictEqual(result.deadline, '2027-01-01');
    assert.strictEqual(result.confidence, 0.6);
  });

  test('rejects empty or one-character messages without calling the LLM', async (t) => {
    const originalGetActiveKey = chat.getActiveKey;
    chat.getActiveKey = () => {
      throw new Error('should not be called');
    };
    t.after(() => {
      chat.getActiveKey = originalGetActiveKey;
    });

    const result = await parseMessage(message('好'), { today: '2026-08-18' });

    assert.strictEqual(result.isTask, false);
    assert.strictEqual(result.confidence, 1);
  });
});
