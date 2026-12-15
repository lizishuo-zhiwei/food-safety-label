import { json } from '../_auth.js';

export async function onRequestGet({ request, env }) {
  const token = new URL(request.url).searchParams.get('token');
  if (!token || token.length > 256) return json({ error: '溯源链接无效' }, 400);

  // 使用同一个数据库快照，避免撤回期间两次查询取到不同状态。
  const [products, records] = await env.DB.batch([
    env.DB.prepare(`
      SELECT b.product_name,b.category,b.lot,b.production_date,b.shelf_life_days,
             b.origin,b.ingredients,b.updated_at,o.name AS organization
      FROM batches b JOIN organizations o ON o.id=b.organization_id
      WHERE b.public_token=? AND b.status='published' AND o.status='active'
    `).bind(token),
    env.DB.prepare(`
      SELECT i.sampled_at,i.lab_name,i.result
      FROM batches b JOIN organizations o ON o.id=b.organization_id
      JOIN inspections i ON i.batch_id=b.id AND i.organization_id=b.organization_id
      WHERE b.public_token=? AND b.status='published' AND o.status='active' AND i.publicly_visible=1
      ORDER BY i.sampled_at DESC,i.id
    `).bind(token)
  ]);
  const batch = products.results[0];
  if (!batch) return json({ error: '批次未公开或链接已撤回' }, 404);
  return json({ batch, inspections: records.results });
}
