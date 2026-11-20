import { readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import destinations from '../frontend/src/data/catalog.json' with { type: 'json' };

const [input, output, option] = process.argv.slice(2);
if (!input || !output || input === output || (option && option !== '--keep-bindings')) {
  throw new Error('Usage: node scripts/upgrade-mongo-workflow.mjs INPUT OUTPUT [--keep-bindings]');
}

const source = JSON.parse(await readFile(input, 'utf8'));
const workflow = Array.isArray(source) ? source[0] : source;
if (!workflow || (Array.isArray(source) && source.length !== 1) || !Array.isArray(workflow.nodes)) {
  throw new Error('Expected exactly one exported workflow.');
}
const find = prefix => {
  const matches = workflow.nodes.filter(node => node.name.startsWith(prefix));
  if (matches.length !== 1) throw new Error('Expected one node with prefix ' + prefix);
  return matches[0];
};
if (find('01 ·').parameters.path !== 'generate-trip-v3' || find('24 ·').parameters.path !== 'virtual-guide-v3') {
  throw new Error('This upgrade expects the MongoDB v3 webhooks.');
}
const engine = await readFile(new URL('../frontend/src/features/trips/tour-engine.js', import.meta.url), 'utf8');
const helpers = new Map(engine.split(/^export /m).slice(1).map(code => [
  /^(?:function|const) (\w+)/.exec(code)?.[1], code.trim()
]));
helpers.set('catalog', 'const catalog = ' + JSON.stringify(destinations) + ';');

const code = (node, names, body) => {
  node.parameters.jsCode = [...names.map(name => {
    if (!helpers.has(name)) throw new Error('Missing helper ' + name);
    return helpers.get(name);
  }), body].join('\n\n');
  new Function('$json', '$', node.parameters.jsCode);
};
const clone = (template, name, x, y) => {
  const duplicate = { ...structuredClone(template), id: randomUUID(), name, position: [x, y] };
  workflow.nodes.push(duplicate);
  return duplicate;
};
const edge = node => ({ node: node.name, type: 'main', index: 0 });
const next = (from, ...targets) => {
  workflow.connections[from.name] = { main: targets.map(target => [edge(target)]) };
};
const get = prefix => find(prefix + ' ·');
const normalize = get('02'), validate = get('03'), validationError = get('05');
const context = get('06'), prompt = get('08'), model = get('09'), parse = get('11'), valid = get('12');
const error = get('13'), audit = get('14'), packing = get('15'), narration = get('16'), reply = get('22');
const guide = find('Hướng dẫn viên An'), guideParse = get('31');

const oldPrompt = prompt.parameters.jsCode;
const marker = 'const options=Array.isArray($json.placeOptions)';
const promptStart = oldPrompt.lastIndexOf(marker);
if (promptStart === -1) throw new Error('Could not locate the verified-location tour prompt.');
const promptTail = oldPrompt.slice(promptStart);

const removable = /^(07 ·|Manual Trigger · Ingest catalog$|Build 21 destination documents$|Recursive Character Text Splitter$|Qdrant · Travel Knowledge RAG$|OpenAI Embeddings · Travel RAG$)/;
const dropped = new Set(workflow.nodes.filter(node => removable.test(node.name)).map(node => node.name));
workflow.nodes = workflow.nodes.filter(node => !dropped.has(node.name));
for (const name of dropped) delete workflow.connections[name];

code(normalize, ['MAX_REQUEST_BYTES', 'jsonBytes', 'normalizeRequest'], [
  'const body = $json.body;',
  'const requestId = "trip-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);',
  'const base = { requestId, startedAt: Date.now(), action: "generate", revision: 0 };',
  'if (!body || typeof body !== "object" || Array.isArray(body)) return [{json:{...base, inputError:"Yêu cầu phải là đối tượng JSON.", code:"INVALID_INPUT", status:400}}];',
  'if (jsonBytes(body) > MAX_REQUEST_BYTES) return [{json:{...base,inputError:"Yêu cầu vượt giới hạn 512 KiB.",code:"INVALID_INPUT",status:413}}];',
  'if (body.action === "email") return [{json:{...base,inputError:"Vietjourney gửi email qua backend.",code:"EMAIL_HANDLED_BY_BACKEND",status:400}}];',
  'const { email, sendEmail, ...preferences } = body;',
  'const placeOptions = Array.isArray(body.placeOptions) ? body.placeOptions.slice(0,16) : [];',
  'return [{json:{...base,request:normalizeRequest(preferences),placeOptions}}];'
].join('\n'));

code(validate, ['catalog', 'validateRequest', 'planBudget'], [
  'const { request, requestId } = $json;',
  'const reject = (error, code, status = 400) => [{json:{valid:false,error,code,status,requestId}}];',
  'if ($json.inputError) return reject($json.inputError, $json.code, $json.status);',
  'const errors = validateRequest(request);',
  'if (errors.length) return reject(errors.join(" "), "INVALID_INPUT");',
  'const audit = planBudget(request);',
  'if (audit.overBudget) return reject("Các khoản đã nhập và dự phòng vượt ngân sách " + (-audit.remaining).toLocaleString("vi-VN") + " đ.", "BUDGET_INSUFFICIENT", 422);',
  'return [{json:{...$json,valid:true}}];'
].join('\n'));
validationError.parameters.options.responseCode = '={{ $json.status || 400 }}';
validationError.parameters.responseBody = '={{ { error: $json.error, code: $json.code, requestId: $json.requestId } }}';
code(context, ['catalog', 'getContext'], 'return [{json:{...$json,destinationContext:getContext($json.request.destination)}}];');
next(context, prompt);
code(prompt, ['planBudget', 'itineraryShape', 'itineraryRules', 'itineraryPrompt'], promptTail);

model.onError = 'continueRegularOutput';
guide.onError = 'continueRegularOutput';
const allowRetry = clone(valid, '36 · Retry malformed itinerary?', valid.position[0] + 210, valid.position[1] + 250);
allowRetry.parameters.conditions.conditions[0].leftValue = '={{ $json.retry === true }}';
allowRetry.parameters.conditions.conditions[0].id = randomUUID();
const prepare = clone(context, '37 · Prepare compact retry', valid.position[0] + 430, valid.position[1] + 250);
const retryModel = clone(model, '38 · Retry itinerary model', valid.position[0] + 650, valid.position[1] + 250);
const parseRetry = clone(parse, '39 · Validate retried itinerary', valid.position[0] + 870, valid.position[1] + 250);
const validRetry = clone(valid, '40 · Retried itinerary valid?', valid.position[0] + 1090, valid.position[1] + 250);
validRetry.parameters.conditions.conditions[0].id = randomUUID();

const parseBody = (retryAllowed) => [
  "const base = $('08 · Build tour prompt').first().json;",
  'const result = $json.text ?? $json.output;',
  'if ($json.error || result == null) return [{json:{valid:false,status:502,code:"AI_PROVIDER_ERROR",error:"Dịch vụ AI chưa phản hồi được. Vui lòng thử lại.",requestId:base.requestId}}];',
  'try {',
  '  return [{json:{...base,itinerary:validateItinerary(result,base.request),valid:true}}];',
  '} catch (e) {',
  '  const truncated = e instanceof SyntaxError && /Unexpected end|Unterminated string/i.test(e.message);',
  '  const failure = {valid:false,status:502,error:truncated ? "AI trả về JSON chưa hoàn chỉnh. Vui lòng tạo lại lịch trình." : "AI chưa tạo được lịch trình hợp lệ. Vui lòng thử lại.",code:truncated ? "AI_OUTPUT_TRUNCATED" : "AI_INVALID_OUTPUT",requestId:base.requestId};',
  retryAllowed ? '  if (Date.now() - base.startedAt < 40000) failure.retry = true;' : '',
  '  return [{json:failure}];',
  '}'
].join('\n');
const parsers = ['catalog', 'getContext', 'validateItinerary'];
code(parse, parsers, parseBody(true));
code(parseRetry, parsers, parseBody(false));
code(prepare, [], [
  "const base = $('08 · Build tour prompt').first().json;",
  'return [{json:{prompt:base.prompt + "\\nTạo lại toàn bộ JSON hợp lệ. Mỗi ngày chỉ cần 3 hoạt động, mô tả 1 câu ngắn, tối đa 3 mẹo. Giữ chính xác số ngày và đủ các trường bắt buộc. Chỉ trả đối tượng JSON."}}];'
].join('\n'));
next(valid, audit, allowRetry);
next(allowRetry, prepare, error);
next(prepare, retryModel);
next(retryModel, parseRetry);
next(parseRetry, validRetry);
next(validRetry, audit, error);
const chat = workflow.nodes.find(node => workflow.connections[node.name]?.ai_languageModel?.some(branch =>
  branch.some(link => link.node === model.name)));
if (!chat) throw new Error('Could not locate the itinerary chat model binding.');
const binding = workflow.connections[chat.name].ai_languageModel.find(branch => branch.some(link => link.node === model.name));
binding.push({ node: retryModel.name, type: 'ai_languageModel', index: 0 });
error.parameters.responseBody = '={{ { error: $json.error, code: $json.code, requestId: $json.requestId } }}';

code(audit, ['catalog', 'getContext', 'planBudget', 'auditTrip'], 'return [{json:{...$json,...auditTrip($json.itinerary,$json.request)}}];');
if (typeof packing.parameters.jsCode !== 'string') throw new Error('Packing list node is missing.');
code(narration, ['makeNarration'], 'return [{json:{...$json,narration:makeNarration($json.itinerary,$json.budgetAudit)}}];');
code(reply, ['publicRequest'], 'const j=$json;return [{json:{schemaVersion:3,action:j.action,requestId:j.requestId,revision:0,itinerary:j.itinerary,destination:j.request.destination,request:publicRequest(j.request),budgetAudit:j.budgetAudit,packing:j.packing,narration:j.narration,sources:j.sources,destinationContext:j.destinationContext,warnings:j.warnings,generatedAt:new Date().toISOString()}}];');

code(get('25'), ['MAX_REQUEST_BYTES', 'MAX_GUIDE_CONTEXT_BYTES', 'catalog', 'jsonBytes', 'compactItinerary', 'normalizeRequest',
  'validateRequest', 'getContext', 'planBudget', 'itineraryShape', 'itineraryRules', 'publicRequest', 'guidePrompt'],
  'try{return [{json:{...guidePrompt($json.body),valid:true}}];}catch(e){return [{json:{valid:false,error:e.message,code:"INVALID_GUIDE_INPUT",status:400}}];}');
code(guideParse, ['catalog', 'normalizeRequest', 'validateRequest', 'getContext', 'planBudget', 'validateItinerary',
  'auditTrip', 'publicRequest', 'makeNarration', 'finalizeTrip', 'applyRequestPatch', 'parseGuide'], [
  "const base = $('25 · Guide context and validation').first().json;",
  'const result = $json.output ?? $json.text;',
  'if ($json.error || result == null) return [{json:{code:"AI_PROVIDER_ERROR",error:"An chưa kết nối được dịch vụ AI. Vui lòng thử lại.",status:502}}];',
  'try { return [{json:parseGuide(result,base)}]; }',
  'catch { return [{json:{code:base.mode==="edit"?"AI_INVALID_PROPOSAL":"AI_INVALID_ANSWER",error:base.mode==="edit"?"An chưa tạo được đề xuất hợp lệ. Hãy thử lại.":"An chưa trả lời được. Hãy thử lại.",status:422}}]; }'
].join('\n'));

const nodeNames = new Set(workflow.nodes.map(node => node.name));
for (const [from, branches] of Object.entries(workflow.connections)) {
  if (!nodeNames.has(from)) throw new Error('Missing connection source: ' + from);
  for (const group of Object.values(branches)) for (const branch of group) for (const link of branch || []) {
    if (!nodeNames.has(link.node)) throw new Error('Missing connection target: ' + link.node);
  }
}

if (option !== '--keep-bindings') {
  workflow.active = false;
  for (const key of ['id', 'versionId', 'activeVersionId', 'meta', 'shared']) delete workflow[key];
  for (const node of workflow.nodes) delete node.credentials;
}
workflow.pinData = {};
const previousTimeout = workflow.settings?.executionTimeout;
workflow.settings = { ...workflow.settings, executionTimeout: previousTimeout > 0 ? Math.min(previousTimeout, 105) : 105 };
await writeFile(output, JSON.stringify(Array.isArray(source) ? [workflow] : workflow, null, 2) + '\n');
console.log('Wrote ' + workflow.nodes.length + ' nodes to ' + output);
