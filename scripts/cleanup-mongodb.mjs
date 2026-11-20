import { readFile } from 'node:fs/promises';
import { MongoClient } from 'mongodb';
import { parseEnv } from './env.mjs';

const env = { ...parseEnv(await readFile(new URL('../.env', import.meta.url), 'utf8').catch(error => {
  if (error.code === 'ENOENT') return '';
  throw error;
})), ...process.env };
const uri = env.MONGODB_URI || 'mongodb://127.0.0.1:27017/vietjourney?replicaSet=rs0&directConnection=true';
const mongo = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
const apply = process.argv.includes('--apply');
const limit = Math.min(500, Math.max(1, Math.trunc(Number(env.CLEANUP_BATCH_LIMIT)) || 100));
const cutoff = days => new Date(Date.now() - days * 86400000).toISOString();
const matches = {
  proposals: { parent: /^trips\/[^/]+\/proposals$/, 'data.snapshotState': 'full', 'data.createdAt': { $lt: cutoff(1) } },
  messages: { parent: /^trips\/[^/]+\/messages$/, 'data.createdAt': { $lt: cutoff(7) } },
  jobRequests: { parent: 'jobs', 'data.requestRetained': true,
    'data.createdAt': { $gte: cutoff(30), $lt: cutoff(7) }, 'data.state': { $nin: ['queued', 'running'] } },
  jobs: { parent: 'jobs', 'data.createdAt': { $lt: cutoff(30) }, 'data.state': { $nin: ['queued', 'running'] } },
  mailJobs: { parent: 'mailJobs', 'data.createdAt': { $lt: cutoff(30) }, 'data.status': { $ne: 'sending' } },
};

try {
  const docs = mongo.db(env.MONGODB_DATABASE || 'vietjourney').collection('vietjourney_documents');
  const results = {};
  for (const [type, query] of Object.entries(matches)) {
    const rows = await docs.find(query, { projection: { _id: 1 } }).sort({ 'data.createdAt': 1 }).limit(limit).toArray();
    results[type] = { candidates: rows.length, changed: 0 };
    if (!apply || !rows.length) continue;
    const filter = { ...query, _id: { $in: rows.map(row => row._id) } };
    if (type === 'proposals') {
      const result = await docs.updateMany(filter, [
        { $set: { 'data.snapshotState': 'receipt', 'data.status': {
          $cond: [{ $eq: ['$data.status', 'pending'] }, 'expired', '$data.status'],
        } } },
        { $unset: ['data.candidate', 'data.before'] },
      ]);
      results[type].changed = result.modifiedCount;
    } else if (type === 'jobRequests') {
      const result = await docs.updateMany(filter, { $set: { 'data.request': {}, 'data.requestRetained': false } });
      results[type].changed = result.modifiedCount;
    } else {
      const result = await docs.deleteMany(filter);
      results[type].changed = result.deletedCount;
    }
  }
  console.log(JSON.stringify({ dryRun: !apply, limit, results }, null, 2));
} catch (error) {
  console.error('Dọn dữ liệu chưa hoàn tất.', error.code || error.name);
  process.exitCode = 1;
} finally {
  await mongo.close();
}
