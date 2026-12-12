/** Server-side helper for the future workflow. Never import into a browser bundle.
 * Keep the immutable command (including request_id/payload_json) across retries.
 * Only timestamp/signature are refreshed; Apps Script returns logical errors as JSON.
 */
const { createHmac, randomUUID } = require('node:crypto');
function createCommand(action, payload, requestId, keyId = 'workflow') {
  if (!requestId) throw new Error('Pass a stable requestId from the workflow execution/event.');
  return Object.freeze({
    api_version: 'v1',
    key_id: keyId,
    request_id: requestId,
    action,
    payload_json: JSON.stringify(payload),
  });
}
function signCommand(command, secret, now = Date.now()) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('A private HMAC key is required.');
  const timestamp = Math.floor(now / 1000);
  const message = [
    'v1',
    command.key_id,
    String(timestamp),
    command.request_id,
    command.action,
    command.payload_json,
  ].join('\n');
  return {
    ...command,
    timestamp,
    signature: createHmac('sha256', secret).update(message, 'utf8').digest('hex'),
  };
}
async function postCommand(url, command, secret, { timeoutMs = 35000 } = {}) {
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url))
    throw new Error('Use the deployed Apps Script /exec URL.');
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'follow',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(signCommand(command, secret)),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  let result;
  try {
    result = JSON.parse(text);
  } catch {
    throw new Error('Apps Script did not return JSON. Check deployment permissions and the /exec URL.');
  }
  if (typeof result.ok !== 'boolean') throw new Error('Unrecognized backend response.');
  return result;
}
module.exports = { createCommand, signCommand, postCommand, newRequestId: () => `workflow-${randomUUID()}` };
