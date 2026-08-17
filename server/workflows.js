const path = require('path');

const { ensureToken } = require('./lib/auth');
const store = require('./lib/store');

const FLOWS_FILE = path.join(__dirname, '..', 'flows.json');
const NODE_RED_URL = 'http://localhost:1880';

function workflowError(code, message, statusCode) {
  const error = new Error(message);
  error.code = code;
  if (statusCode) error.statusCode = statusCode;
  return error;
}

function createWorkflowService(dependencies = {}) {
  const readDefinition = dependencies.readDefinition || (() => store.readJson(FLOWS_FILE, []));
  const writeDefinition =
    dependencies.writeDefinition || ((definition) => store.writeJsonAtomic(FLOWS_FILE, definition));
  const fetchImpl = dependencies.fetchImpl || fetch;
  const ensureApiToken = dependencies.ensureApiToken || ensureToken;
  const adapterUrl = dependencies.adapterUrl || NODE_RED_URL;

  function records() {
    const definition = readDefinition();
    const flows = Array.isArray(definition) ? definition : [];
    return flows
      .filter((flow) => flow.type === 'tab')
      .map((tab) => {
        const nodes = flows.filter((flow) => flow.z === tab.id && flow.type !== 'tab');
        const injectId = nodes.find((node) => node.type === 'inject')?.id || null;
        return {
          id: tab.id,
          name: tab.label || '未命名工作流',
          nodeCount: nodes.length,
          disabled: !!tab.disabled,
          injectId,
          triggerable: !!injectId
        };
      });
  }

  async function requestAdapter(pathname, body) {
    const response = await fetchImpl(adapterUrl + pathname, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Token': ensureApiToken()
      },
      body: JSON.stringify(body)
    });
    if (!response.ok) {
      throw workflowError('WORKFLOW_ADAPTER_ERROR', `Node-RED request failed: ${response.status}`, 502);
    }
    return { ok: true };
  }

  function list() {
    try {
      return records();
    } catch {
      return [];
    }
  }

  async function trigger(id, params = {}) {
    const workflow = list().find((record) => record.id === id);
    if (!workflow) throw workflowError('WORKFLOW_NOT_FOUND', `workflow not found: ${id}`, 404);
    if (!workflow.triggerable) {
      throw workflowError('WORKFLOW_NOT_TRIGGERABLE', `workflow has no trigger node: ${id}`, 404);
    }
    const entries = Object.entries(params);
    const body = entries.length
      ? {
          __user_inject_props__: entries.map(([key, value]) => ({ p: key, v: String(value), vt: 'str' }))
        }
      : {};
    return requestAdapter('/admin/inject/' + encodeURIComponent(workflow.injectId), body);
  }

  function createLauncher(workflowId, defaultParams = {}) {
    return (overrideParams = {}) => trigger(workflowId, { ...defaultParams, ...overrideParams });
  }

  function getDefinition() {
    const definition = readDefinition();
    return Array.isArray(definition) ? definition : [];
  }

  function saveDefinition(definition) {
    if (!Array.isArray(definition)) throw new TypeError('workflow definition must be an array');
    writeDefinition(definition);
    return definition;
  }

  async function deployDefinition(definition) {
    if (!Array.isArray(definition)) throw new TypeError('workflow definition must be an array');
    return requestAdapter('/admin/flows', definition);
  }

  return { list, trigger, createLauncher, getDefinition, saveDefinition, deployDefinition };
}

const workflowService = createWorkflowService();

module.exports = { ...workflowService, createWorkflowService };
