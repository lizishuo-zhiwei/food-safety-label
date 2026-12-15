import { json, uid, body } from './_auth.js';
import { authorize, commitChange, validText, validDate } from './_records.js';

export async function onRequestGet({ request, env }) {
  const { user, error } = await authorize(request, env);
  if (error) return error;
  const { results = [] } = await env.DB.prepare(`
    SELECT id,lot,product_name,category,production_date,shelf_life_days,origin,ingredients,status,
           CASE WHEN status='published' THEN public_token END AS public_token,updated_at
    FROM batches WHERE organization_id=? ORDER BY updated_at DESC,id
  `).bind(user.organization_id).all();
  return json({ batches: results });
}

export async function onRequestPost({ request, env }) {
  const { user, error } = await authorize(request, env, 'owner', 'operator');
  if (error) return error;
  const d = await body(request);
  if (!validText(d?.lot, 100, true) || !validText(d.product_name, 160, true) ||
      !validText(d.category, 80, true) || !validText(d.origin, 200) || !validText(d.ingredients, 2000)) {
    return json({ error: '请填写批次编号、产品名称和食品类别，并核对字段长度' }, 400);
  }
  const days = d.shelf_life_days;
  const hasDays = days != null && days !== '';
  if ((d.production_date != null && d.production_date !== '' && !validDate(d.production_date)) ||
      (hasDays && (!['number', 'string'].includes(typeof days) || !/^\d+$/.test(String(days)) ||
       !Number.isSafeInteger(Number(days)) || Number(days) < 1))) {
    return json({ error: '请填写有效生产日期，保质期应为正整数天' }, 400);
  }
  const id = uid(), lot = d.lot.trim();
  const insert = env.DB.prepare(`
    INSERT INTO batches(id,organization_id,lot,product_name,category,production_date,shelf_life_days,origin,ingredients,created_by)
    VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(organization_id,lot) DO NOTHING
  `).bind(id, user.organization_id, lot, d.product_name.trim(), d.category.trim(), d.production_date || null,
    hasDays ? Number(days) : null, d.origin?.trim() || null, d.ingredients?.trim() || null, user.id);
  const ok = await commitChange(env.DB, insert, user, 'create', 'batch', id, { lot });
  if (!ok) return json({ error: '本企业已使用该批次编号' }, 409);
  return json({ id }, 201);
}
