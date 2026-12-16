// Produce an import for this instance from the portable n8n export.
const fs = require('node:fs');
const path = require('node:path');
const credentialId = process.argv[2];
if (!credentialId || !/^[a-zA-Z0-9_-]+$/.test(credentialId)) throw Error('Se requiere el ID de la credencial OpenAI de Turismo Tropical.');
const stream = process.argv[3] === 'stream';
const filename = stream ? 'tropi-stream.workflow.json' : 'turismo-tropical.workflow.json';
const workflow = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../n8n', filename), 'utf8'));
workflow.id = stream ? 'TurismoTropiLive' : 'TurismoTropicalVPS';
for (const node of workflow.nodes) {
  if (node.parameters?.url?.startsWith('http://127.0.0.1:4173/internal/')) {
    node.parameters.url = node.parameters.url.replace('127.0.0.1', 'gateway');
  }
  if (node.credentials?.openAiApi) node.credentials.openAiApi = {id:credentialId, name:'Turismo Tropical - OpenAI'};
}
process.stdout.write(JSON.stringify(workflow));
