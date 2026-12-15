import { body, json, uid } from './_auth.js';
import { authorize, validText } from './_records.js';
import { billingError, catalog, conflict, currentPlan, durations, record, revisionMatch, subscription } from './_platform.js';

export async function onRequestGet({ request, env }) {
  const { user, error } = await authorize(request, env, 'owner');
  if (error) return error;
  const org = user.organization_id;
  try {
    const [sub, history] = await env.DB.batch([
      env.DB.prepare('SELECT plan,expires_at,revision FROM organization_subscriptions WHERE organization_id=?').bind(org),
      env.DB.prepare(`
        SELECT id,plan,months,amount_fen,status,created_at,handled_at,reason,service_from,service_until
        FROM billing_orders WHERE organization_id=?
        ORDER BY (status='pending') DESC,created_at DESC,id DESC LIMIT 10
      `).bind(org)
    ]);
    const item = sub.results[0] || null;
    return json({ catalog, durations, subscription: item, active_plan: currentPlan(item, new Date().toISOString()),
      orders: history.results });
  } catch (err) {
    return billingError(err);
  }
}

export async function onRequestPost({ request, env }) {
  const { user, error } = await authorize(request, env, 'owner');
  if (error) return error;
  const d = await body(request);
  const org = user.organization_id, db = env.DB;
  const now = new Date().toISOString();
  try {
    if (d?.action === 'cancel' && validText(d.order_id, 64, true)) {
      const [result] = await db.batch([
        db.prepare(`
          UPDATE billing_orders SET status='cancelled',handled_at=?,handled_by=?,decision_id=?
          WHERE id=? AND organization_id=? AND status='pending'
        `).bind(now, user.id, uid(), d.order_id, org),
        record(db, org, user.id, 'cancel', d.order_id, {}, now)
      ]);
      return result.meta.changes === 1 ? json({ ok: true }) : conflict();
    }
    const plan = catalog.find(p => p.id === d?.plan);
    if (d?.action !== 'request' || !plan || !durations.includes(d.months)) {
      return json({ error: '请核对套餐和申请时长' }, 400);
    }
    const amount = plan.unit_fen * d.months;
    if (d.expected_fen !== amount) return json({ error: '报价已更新，请刷新后确认金额' }, 409);
    const prior = await subscription(db, org);
    const active = currentPlan(prior, now);
    if (active !== 'trial' && active !== plan.id) {
      return json({ error: '有效期内仅支持同档续期。如需变更套餐，请联系平台管理员' }, 409);
    }
    if (d.revision !== (prior?.revision || '')) return conflict();
    const id = uid();
    const [inserted] = await db.batch([
      db.prepare(`
        INSERT INTO billing_orders(id,organization_id,requested_by,plan,months,unit_fen,amount_fen,created_at)
        SELECT ?,?,?,?,?,?,?,? WHERE ` + revisionMatch + `
        AND EXISTS (SELECT 1 FROM organizations WHERE id=? AND status='active')
      `).bind(id, org, user.id, plan.id, d.months, plan.unit_fen, amount, now, org, d.revision, org),
      record(db, org, user.id, 'request', id, { plan: plan.id, months: d.months, amount_fen: amount }, now)
    ]);
    return inserted.meta.changes === 1 ? json({ id, amount_fen: amount, status: 'pending' }, 201) : conflict();
  } catch (err) {
    return billingError(err);
  }
}
