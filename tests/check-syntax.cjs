const fs = require('node:fs');
const vm = require('node:vm');
for (const file of [
  'code.gs',
  'shared.js',
  'client.js',
  'admin.js',
  'integration-config.js',
  'sync.js',
  'server.cjs',
  'gateway-client.js',
  'voice.js',
  'chat-experience.js',
  'integration/travel-discovery.cjs',
  'integration/advice.cjs',
  'integration/commercial-continuity.cjs',
  'integration/catalog-cache.cjs',
  'integration/conversation-context.cjs',
  'integration/customer-details.cjs',
  'agent/customer-language.cjs',
  'integration/job-runner.cjs',
  'integration/conversation-buffer.cjs',
  'admin-assistant.js',
  'admin-catalog.js',
  'admin-brand.js',
  'admin-account.js',
  'integration/account.cjs',
  'integration/admin-assistant.cjs',
  'integration/admin-catalog.cjs',
  'integration/admin-records.cjs',
  'integration/admin-setup.cjs',
  'pwa.js',
  'notification-center.js',
  'service-worker.js',
  'booking-celebration.js',
  'integration/controller.cjs',
  'integration/gateway.cjs',
  'integration/store.cjs',
  'integration/push-service.cjs',
  'agent/model-adapter.cjs',
  'integration/backend-client.cjs',
]) {
  new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file });
  console.log('Syntax OK: ' + file);
}
for (const file of ['appsscript.json', 'package.json', 'n8n/turismo-tropical.workflow.json', 'n8n/tropi-stream.workflow.json']) {
  const value = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const node of value.nodes || []) {
    if (node.type === 'n8n-nodes-base.code' && typeof node.parameters?.jsCode === 'string')
      new Function(node.parameters.jsCode);
  }
}
