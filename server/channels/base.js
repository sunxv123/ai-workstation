/**
 * Base interface for every inbound message channel.
 */
class BaseChannel {
  constructor(id, name, config = {}) {
    this.id = id;
    this.name = name;
    this.config = config;
    this._started = false;
    this._onMessage = null;
  }

  onMessage(callback) {
    this._onMessage = callback;
  }

  emitMessage(normalizedMessage) {
    if (this._onMessage) return this._onMessage(normalizedMessage);
    return undefined;
  }

  async start() {
    this._started = true;
  }

  async stop() {
    this._started = false;
  }

  isRunning() {
    return this._started;
  }

  async handleWebhook(req, res) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'webhook not implemented for ' + this.id }));
  }

  getStatus() {
    return {
      id: this.id,
      name: this.name,
      running: this._started,
      mode: this.config.mode || 'unknown',
      configured: !!this.config.configured
    };
  }
}

module.exports = { BaseChannel };
