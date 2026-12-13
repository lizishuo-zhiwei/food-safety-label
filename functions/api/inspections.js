import { json, uid, current, body } from './_auth.js';

export async function onRequestGet({ request, env }) {
  const user = await current(request, env);
  if (!user) return json({ error: '请先登录' }, 401);

  const { results = [] } = await env.DB.prepare(
    'SELECT i.id, i.batch_id, b.lot, i.sample_code, i.sampled_at, i.lab_name, i.report_number, i.result, i.notes, i.publicly_visible FROM inspections i JOIN batches b ON b.id=i.batch_id WHERE i.organization_id=? ORDER BY i.created_at DESC'
  ).bind(user.organization_id).all();

  return json({ inspections: results });
}

export async function onRequestPost({ request, env }) {
  const user = await current(request, env);
  if (!user) return json({ error: '请先登录' }, 401);
  if (user.role !== 'quality') {
    return json({ error: '只有质检员可以录入检验记录' }, 403);
  }

  const data = await body(request);
  if (
    !data || !data.batch_id || !data.sample_code || !data.sampled_at ||
    !['pending', 'pass', 'fail', 'inconclusive'].includes(data.result)
  ) {
    return json({ error: '请填写批次、样品编号、日期和检测结果' }, 400);
  }

  const batch = await env.DB.prepare(
    'SELECT id, status FROM batches WHERE id=? AND organization_id=?'
  ).bind(data.batch_id, user.organization_id).first();
  if (!batch) return json({ error: '找不到所属批次' }, 404);
  if (batch.status !== 'submitted') {
    return json({ error: '请等待管理员提交批次后再进行质检' }, 409);
  }

  const id = uid();
  await env.DB.prepare(
    'INSERT INTO inspections(id,organization_id,batch_id,sample_code,sampled_at,sampled_by,lab_name,report_number,result,notes,publicly_visible) VALUES(?,?,?,?,?,?,?,?,?,?,?)'
  ).bind(
    id,
    user.organization_id,
    data.batch_id,
    data.sample_code,
    data.sampled_at,
    user.id,
    data.lab_name || null,
    data.report_number || null,
    data.result,
    data.notes || null,
    data.publicly_visible ? 1 : 0
  ).run();

  return json({ id }, 201);
}
