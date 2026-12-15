import { json, uid, body } from './_auth.js';
import { authorize, commitChange, batchConflict, validDate, validText } from './_records.js';

export async function onRequestGet({ request, env }) {
  const { user, error } = await authorize(request, env);
  if (error) return error;
  const { results = [] } = await env.DB.prepare(`
    SELECT i.id,i.batch_id,b.lot,i.sample_code,i.sampled_at,i.lab_name,
           i.report_number,i.result,i.notes,i.publicly_visible
    FROM inspections i JOIN batches b ON b.id=i.batch_id AND b.organization_id=i.organization_id
    WHERE i.organization_id=? ORDER BY i.created_at DESC,i.id
  `).bind(user.organization_id).all();
  return json({ inspections: results });
}

export async function onRequestPost({ request, env }) {
  const { user, error } = await authorize(request, env, 'quality');
  if (error) return error;
  const d = await body(request);
  if (!validText(d?.batch_id, 128, true) || !validText(d.lab_name, 160) ||
      !validText(d.report_number, 120) || !validText(d.notes, 1500) ||
      !['pending', 'pass', 'fail', 'inconclusive'].includes(d.result) ||
      ![undefined, false, true, 0, 1, 'on', 'off', '0', '1', 'false', 'true'].includes(d.publicly_visible)) {
    return json({ error: '请核对批次、检测结果、公开选项和字段长度' }, 400);
  }

  const visible = [true, 1, '1', 'on', 'true'].includes(d.publicly_visible) ? 1 : 0;
  const lab = d.lab_name?.trim() || null;
  const report = d.report_number?.trim() || null;
  const notes = d.notes?.trim() || null;
  const details = { batch_id: d.batch_id, result: d.result, publicly_visible: visible };

  if (d.inspection_id !== undefined) {
    if (!validText(d.inspection_id, 128, true) || !['pass', 'fail'].includes(d.result)) {
      return json({ error: '请选择样品并填写最终结果' }, 400);
    }
    const prior = await env.DB.prepare(`
      SELECT sample_code,result,lab_name,report_number,notes,publicly_visible
      FROM inspections WHERE id=? AND batch_id=? AND organization_id=?
    `).bind(d.inspection_id, d.batch_id, user.organization_id).first();
    if (!prior) return json({ error: '找不到该样品' }, 404);
    if (!['pending', 'inconclusive'].includes(prior.result)) {
      return json({ error: '该样品已有最终结果，请刷新查看' }, 409);
    }
    const update = env.DB.prepare(`
      UPDATE inspections SET result=?,lab_name=?,report_number=?,notes=?,publicly_visible=?
      WHERE id=? AND batch_id=? AND organization_id=? AND result=?
      AND EXISTS (SELECT 1 FROM batches b WHERE b.id=inspections.batch_id
                  AND b.organization_id=inspections.organization_id AND b.status='submitted')
    `).bind(d.result, lab, report, notes, visible, d.inspection_id, d.batch_id, user.organization_id, prior.result);
    const ok = await commitChange(env.DB, update, user, 'finalize', 'inspection', d.inspection_id,
      { ...details, previous: prior });
    if (!ok) return json({ error: '该批次或样品状态已变化，请刷新查看' }, 409);
    return json({ id: d.inspection_id });
  }

  if (!validText(d.sample_code, 100, true) || !validDate(d.sampled_at)) {
    return json({ error: '请填写样品编号和有效的抽样日期' }, 400);
  }
  const id = uid();
  const sample = d.sample_code.trim();
  const insert = env.DB.prepare(`
    INSERT INTO inspections(id,organization_id,batch_id,sample_code,sampled_at,lab_name,report_number,result,notes,publicly_visible)
    SELECT ?,b.organization_id,b.id,?,?,?,?,?,?,? FROM batches b
    WHERE b.id=? AND b.organization_id=? AND b.status='submitted'
      AND NOT EXISTS (SELECT 1 FROM inspections i WHERE i.organization_id=b.organization_id
                      AND i.batch_id=b.id AND trim(i.sample_code)=? COLLATE NOCASE)
  `).bind(id, sample, d.sampled_at, lab, report, d.result, notes, visible, d.batch_id, user.organization_id, sample);
  const ok = await commitChange(env.DB, insert, user, 'inspect', 'inspection', id, { ...details, sample_code: sample });
  if (!ok) return batchConflict(env.DB, user, d.batch_id, '批次未处于送检状态，或样品编号已存在。待检样品请点“补录结果”');
  return json({ id }, 201);
}
