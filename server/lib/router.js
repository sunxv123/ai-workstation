function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compilePath(routePath) {
  const paramNames = [];
  const segments = routePath.split('/').map((segment) => {
    if (!segment.startsWith(':')) return escapeRegExp(segment);
    const name = segment.slice(1);
    if (!name) throw new Error('route parameter name is required: ' + routePath);
    paramNames.push(name);
    return '([^/]+)';
  });
  return { paramNames, pattern: new RegExp(`^${segments.join('/')}$`) };
}

/**
 * Build an ordered dispatcher for { method, path, handler } route records.
 * Handlers receive (req, res, context), with decoded named segments in context.params.
 */
function createRouter(routes) {
  const compiledRoutes = routes.map((route) => ({
    ...route,
    method: String(route.method).toUpperCase(),
    ...compilePath(route.path)
  }));

  return async function dispatch(req, res, context = {}) {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const method = String(req.method || '').toUpperCase();

    for (const route of compiledRoutes) {
      if (route.method !== method) continue;
      const match = route.pattern.exec(pathname);
      if (!match) continue;

      context.params = {};
      for (let index = 0; index < route.paramNames.length; index++) {
        context.params[route.paramNames[index]] = decodeURIComponent(match[index + 1]);
      }
      await route.handler(req, res, context);
      return true;
    }
    return false;
  };
}

module.exports = { createRouter };
