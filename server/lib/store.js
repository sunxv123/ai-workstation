const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const locks = new Map();

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(file, data) {
  const target = path.resolve(file);
  const dir = path.dirname(target);
  const random = crypto.randomBytes(8).toString('hex');
  const temp = path.join(dir, `.${path.basename(target)}.${process.pid}.${random}.tmp`);

  fs.mkdirSync(dir, { recursive: true });
  try {
    fs.writeFileSync(temp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(temp, target);
  } catch (error) {
    try {
      fs.unlinkSync(temp);
    } catch (cleanupError) {
      if (cleanupError.code !== 'ENOENT') error.cleanupError = cleanupError;
    }
    throw error;
  }
}

async function updateJson(file, updater, fallback) {
  const target = path.resolve(file);
  const previous = locks.get(target) || Promise.resolve();
  const operation = previous
    .catch(() => undefined)
    .then(() => {
      const updated = updater(readJson(target, fallback));
      writeJsonAtomic(target, updated);
      return updated;
    });

  locks.set(target, operation);
  try {
    return await operation;
  } finally {
    if (locks.get(target) === operation) locks.delete(target);
  }
}

function updateJsonSync(file, updater, fallback) {
  const target = path.resolve(file);
  const updated = updater(readJson(target, fallback));
  writeJsonAtomic(target, updated);
  return updated;
}

module.exports = { readJson, writeJsonAtomic, updateJson, updateJsonSync };
