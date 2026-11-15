// One real end-to-end call to Higgsfield using the settings in .env.
// Prints the raw responses so field names and the finished payload can be checked.
// THIS SPENDS CREDITS: it generates one short clip.
//
//   npm run higgsfield:check
//   npm run higgsfield:check -- "your own prompt"
import axios from 'axios';
import { config } from '../src/config.js';
import { composePrompt } from '../src/validation.js';
import { extractVideoUrl, normalizeStatus, TERMINAL_STATUSES } from '../src/higgsfield.js';

const hf = config.higgsfield;
if (!hf.credential) {
  console.error('Set HIGGSFIELD_API_KEY and HIGGSFIELD_API_SECRET in .env first.');
  process.exit(1);
}

const prompt = process.argv[2] || 'A lantern festival on a wide river at dusk, families releasing paper lights from wooden boats';
const input = {
  ...hf.extraInput,
  prompt: composePrompt({ prompt, styleTags: ['Golden hour', 'Slow push-in'] }),
  duration: 5,
  aspect_ratio: '16:9',
};
const http = axios.create({
  baseURL: hf.baseUrl,
  timeout: 30_000,
  headers: { Authorization: `Key ${hf.credential}`, 'Content-Type': 'application/json' },
  validateStatus: () => true,
});
const show = (label, res) => console.log(`\n${label} → HTTP ${res.status}\n${JSON.stringify(res.data, null, 2)}`);

console.log(`Model: ${hf.textToVideoModel}\nInput: ${JSON.stringify(input, null, 2)}`);
const submit = await http.post(`/${hf.textToVideoModel}`, input);
show('Submit', submit);
if (submit.status >= 400) {
  const hint =
    submit.status === 401 || submit.status === 403
      ? 'The key or secret was rejected.'
      : submit.status === 404
        ? 'That model id does not exist. Set HIGGSFIELD_T2V_MODEL to an id from the Higgsfield docs.'
        : submit.status === 402
          ? 'The account has no credits.'
          : 'The model rejected an input field. Compare the Input above with the model page in the docs.';
  console.error(`\nFAILED: ${hint}`);
  process.exit(1);
}

const requestId = submit.data.request_id || submit.data.id;
let last = '';
for (let i = 0; i < 120; i += 1) {
  await new Promise((r) => setTimeout(r, 5000));
  const res = await http.get(`/requests/${requestId}/status`);
  const status = normalizeStatus(res.data?.status);
  if (res.status >= 400) {
    show('Status', res);
    process.exit(1);
  }
  if (status !== last) console.log(`[${new Date().toLocaleTimeString()}] ${res.data?.status} (read as "${status}")`);
  last = status;
  if (TERMINAL_STATUSES.has(status)) {
    show('Final status', res);
    const url = extractVideoUrl(res.data);
    console.log(url ? `\nOK: Convoy will use this video URL:\n${url}` : '\nPROBLEM: no video URL found in that payload. Share the JSON above so the parser can be fixed.');
    process.exit(url ? 0 : 1);
  }
}
console.error('\nGave up after 10 minutes.');
process.exit(1);
