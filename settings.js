/**
 * Node-RED settings for AI Workstation
 * - 编辑器画布位于 /admin（httpAdminRoot）
 * - 静态首页由 httpStatic 托管在 /
 * - 业务 API（/api/*）由独立服务 api-server.js 提供（端口 1999）
 */
module.exports = {
  flowFile: 'flows.json',
  flowFilePretty: true,
  userDir: __dirname,
  httpAdminRoot: '/admin',
  httpStatic: __dirname + '/public',
  disableEditor: false,
  // 仅本机监听，防止局域网访问画布和首页
  uiHost: '127.0.0.1',
  // 画布鉴权：设置环境变量 NR_ADMIN_PASS 后访问 /admin 需要用户名 admin + 该密码
  // （未设置则保持无密码，仅本机可访问，适合纯本地使用）
  adminAuth: process.env.NR_ADMIN_PASS ? {
    type: 'credentials',
    users: [{
      username: 'admin',
      password: require('bcryptjs').hashSync(process.env.NR_ADMIN_PASS, 8),
      permissions: '*'
    }]
  } : undefined,
  logging: {
    console: {
      level: 'info',
      metrics: false,
      audit: false
    }
  }
};
