import { body, json, uid } from './_auth.js';
import { authorize, validDate, validText } from './_records.js';
import { adminCheck, beijingDate, billingError, conflict, currentPlan, extend, isPlatformAdmin,
  plans, record, revisionMatch, savePlan, replacePlan, subscription } from './_platform.js';

const pageSize = 20;

async function access(request, env) {
  const auth = await authorize(request, env, 'owner');
  if (auth.error) return auth;
  if (!await isPlatformAdmin(env.DB, auth.user)) {
    return { error: json({ error: '该账号没有平台管理权限' }, 403) };
  }
  return auth;
}

const summarySql = `
  SELECT COUNT(*) AS organizations,
    COUNT(CASE WHEN o.status='active' AND s.expires_at>? THEN 1 END) AS active_plans,
    COUNT(CASE WHEN o.status='active' AND s.expires_at>? AND s.expires_at<=? THEN 1 END) AS due,
    (SELECT COUNT(*) FROM billing_orders WHERE status='pending') AS pending,
    (SELECT COALESCE(SUM(amount_fen),0) FROM billing_orders WHERE status='paid') AS paid_fen
  FROM organizations o LEFT JOIN organization_subscriptions s ON s.organization_id=o.id`;

// SQL 片段只来自固定的视图与筛选项。检索文字作为参数绑定。
function listSpec(view, filter, q, now, soon) {
  const args = [], where = [];
  let fields, from, order, search;
  if (view === 'companies') {
    fields = `o.id,o.name,o.status,o.created_at,s.plan,s.expires_at,COALESCE(s.revision,'') AS revision,
      (SELECT COUNT(*) FROM memberships m WHERE m.organization_id=o.id) AS member_count,
      (SELECT email FROM users u JOIN memberships m ON m.user_id=u.id
        WHERE m.organization_id=o.id AND m.role='owner' ORDER BY m.created_at LIMIT 1) AS owner_email,
      EXISTS (SELECT 1 FROM memberships m JOIN platform_admins a ON m.user_id=a.user_id
              WHERE m.organization_id=o.id) AS protected,
      EXISTS (SELECT 1 FROM billing_orders b WHERE b.organization_id=o.id AND b.status='pending') AS pending`;
    from = 'organizations o LEFT JOIN organization_subscriptions s ON s.organization_id=o.id';
    order = 'o.created_at DESC,o.id DESC';
    search = `o.name || ' ' || o.id || ' ' || COALESCE((SELECT group_concat(u.email) FROM memberships m
      JOIN users u ON u.id=m.user_id WHERE m.organization_id=o.id AND m.role='owner'),'')`;
    if (filter === 'due') {
      where.push("o.status='active' AND s.expires_at>? AND s.expires_at<=?");
      args.push(now, soon);
    } else if (filter === 'expired') {
      where.push('s.expires_at<=?');
      args.push(now);
    } else if (filter === 'suspended') {
      where.push("o.status='platform_suspended'");
    } else if (filter === 'trial') {
      where.push("(s.plan IS NULL OR s.plan='trial' OR s.expires_at<=?)");
      args.push(now);
    } else if (plans.has(filter)) {
      where.push("o.status='active' AND s.plan=? AND s.expires_at>?");
      args.push(filter, now);
    } else if (filter) return null;
  } else if (view === 'orders') {
    fields = `b.id,b.organization_id,o.name,o.status AS company_status,u.email,b.plan,b.months,b.unit_fen,
      b.amount_fen,b.status,b.created_at,b.handled_at,b.payment_ref,b.reason,b.service_from,b.service_until`;
    from = 'billing_orders b JOIN organizations o ON o.id=b.organization_id JOIN users u ON u.id=b.requested_by';
    order = "(b.status='pending') DESC,b.created_at DESC,b.id DESC";
    search = "o.name || ' ' || o.id || ' ' || u.email || ' ' || b.id || ' ' || COALESCE(b.payment_ref,'')";
    if (filter) {
      if (!['pending','paid','rejected','cancelled'].includes(filter)) return null;
      where.push('b.status=?');
      args.push(filter);
    }
  } else if (view === 'events' && !filter) {
    fields = 'e.id,e.action,e.order_id,e.created_at,e.details,o.name,u.email';
    from = 'platform_events e JOIN organizations o ON o.id=e.organization_id JOIN users u ON u.id=e.actor_id';
    order = 'e.created_at DESC,e.rowid DESC';
    search = "o.name || ' ' || o.id || ' ' || u.email || ' ' || COALESCE(e.order_id,'')";
  } else return null;
  if (q) {
    where.push('instr(lower(' + search + '),lower(?))>0');
    args.push(q);
  }
  return { fields, source: ' FROM ' + from + (where.length ? ' WHERE ' + where.join(' AND ') : ''), order, args };
}

export async function onRequestGet({ request, env }) {
  const { error } = await access(request, env);
  if (error) return error;
  const params = new URL(request.url).searchParams;
  const view = params.get('view') || 'companies';
  const q = (params.get('q') || '').trim();
  const page = Number(params.get('page') || 1);
  const now = new Date().toISOString();
  const soon = new Date(Date.parse(now) + 7*864e5).toISOString();
  const spec = listSpec(view, params.get('filter') || '', q, now, soon);
  if (!spec || !Number.isSafeInteger(page) || page < 1 || page > 1000000 || q.length > 254) {
    return json({ error: '请核对检索条件' }, 400);
  }
  const { fields, source, order, args } = spec;
  const count = env.DB.prepare('SELECT COUNT(*) AS total' + source);
  try {
    const [stats, total, rows] = await env.DB.batch([
      env.DB.prepare(summarySql).bind(now, now, soon),
      args.length ? count.bind(...args) : count,
      env.DB.prepare('SELECT ' + fields + source + ' ORDER BY ' + order + ' LIMIT ? OFFSET ?')
        .bind(...args, pageSize, (page-1)*pageSize)
    ]);
    return json({ summary: stats.results[0], rows: rows.results, now, soon,
      page, page_size: pageSize, total: total.results[0].total });
  } catch (err) {
    return billingError(err);
  }
}

function reasonOK(reason) {
  return validText(reason, 200, true);
}

async function setCompanyStatus(db, actor, d, now) {
  const suspend = d.action === 'suspend';
  const [before, after] = suspend ? ['active', 'platform_suspended'] : ['platform_suspended', 'active'];
  if (!reasonOK(d.reason) || d.organization_id === actor.organization_id) {
    return json({ error: '不能停用自身企业，请核对目标企业及变更原因' }, 400);
  }
  const org = d.organization_id;
  const eventId = uid();
  const [changed] = await db.batch([
    db.prepare(`
      UPDATE organizations SET status=? WHERE id=? AND status=?
        AND NOT EXISTS (SELECT 1 FROM platform_admins p JOIN memberships m ON m.user_id=p.user_id
                        WHERE m.organization_id=organizations.id)
        AND ` + adminCheck).bind(after, org, before, actor.id),
    record(db, org, actor.id, d.action, null, { reason: d.reason.trim() }, now, eventId),
    db.prepare(`
      DELETE FROM sessions WHERE user_id IN (SELECT user_id FROM memberships WHERE organization_id=?)
      AND EXISTS (SELECT 1 FROM platform_events WHERE id=?)
    `).bind(org, eventId)
  ]);
  return changed.meta.changes === 1 ? json({ ok: true }) : conflict();
}

async function setPlan(db, actor, d, now) {
  const org = d.organization_id;
  const trial = d.plan === 'trial';
  if (!reasonOK(d.reason) || (typeof d.revision !== 'string' || d.revision.length > 64) ||
      (!trial && (!plans.has(d.plan) || !validDate(d.until) || d.until < beijingDate() || d.until > '9998-12-31'))) {
    return json({ error: '请核对套餐、到期日期和调整原因' }, 400);
  }
  const until = trial ? null : new Date(d.until + 'T23:59:59.999+08:00').toISOString();
  const old = await subscription(db, org);
  if ((old?.revision || '') !== d.revision) return conflict();
  const [changed] = await db.batch([
    db.prepare(savePlan + revisionMatch + `
      AND EXISTS (SELECT 1 FROM organizations WHERE id=? AND status='active')
      AND NOT EXISTS (SELECT 1 FROM billing_orders WHERE organization_id=? AND status='pending')
      AND ` + adminCheck + replacePlan)
      .bind(org, d.plan, until, uid(), now, org, d.revision, org, org, actor.id),
    record(db, org, actor.id, 'set_plan', null, { reason: d.reason.trim(), plan: d.plan,
      until, old_plan: old?.plan || 'trial', old_until: old?.expires_at || null }, now)
  ]);
  if (!changed.meta.changes) return json({ error: '企业状态或套餐已变更，或有待处理订单，请刷新核对' }, 409);
  return json({ ok: true });
}

async function decide(db, actor, d, now) {
  if (!validText(d.order_id, 64, true)) return json({ error: '缺少订单号' }, 400);
  const org = d.organization_id;
  const decision = uid();
  if (d.action === 'reject') {
    if (!reasonOK(d.reason)) return json({ error: '请填写给企业的退回原因' }, 400);
    const [changed] = await db.batch([
      db.prepare(`
        UPDATE billing_orders SET status='rejected',reason=?,handled_by=?,handled_at=?,decision_id=?
        WHERE id=? AND organization_id=? AND status='pending' AND ` + adminCheck)
        .bind(d.reason.trim(), actor.id, now, decision, d.order_id, org, actor.id),
      record(db, org, actor.id, 'reject', d.order_id, { reason: d.reason.trim() }, now, decision)
    ]);
    return changed.meta.changes === 1 ? json({ ok: true }) : conflict();
  }

  if (!validText(d.payment_ref, 100, true) || !Number.isSafeInteger(d.amount_fen)) {
    return json({ error: '请按实际收款记录填写金额及唯一流水号' }, 400);
  }
  const order = await db.prepare(`
    SELECT id,plan,months,amount_fen FROM billing_orders
    WHERE id=? AND organization_id=? AND status='pending'
  `).bind(d.order_id, org).first();
  if (!order) return conflict();
  if (order.amount_fen !== d.amount_fen) {
    return json({ error: '实收金额与订单金额不一致，请先核对' }, 400);
  }
  const old = await subscription(db, org);
  const active = currentPlan(old, now);
  if (active !== 'trial' && active !== order.plan) return conflict();
  const start = active === 'trial' ? now : old.expires_at;
  const until = extend(start, order.months);
  if (until.startsWith('+')) return json({ error: '到期日超出可登记范围，请核对套餐' }, 400);

  // 只有本次决定对应的订单完成了状态切换，才允许写入套餐。
  // 并发核款或重复点击时，失败方不能使用已完成的订单再次续期。
  const [paid] = await db.batch([
    db.prepare(`
      UPDATE billing_orders SET status='paid',handled_by=?,handled_at=?,payment_ref=?,
        service_from=?,service_until=?,decision_id=?
      WHERE id=? AND organization_id=? AND status='pending' AND amount_fen=?
        AND EXISTS (SELECT 1 FROM organizations WHERE id=? AND status='active')
        AND ` + revisionMatch + ' AND ' + adminCheck)
      .bind(actor.id, now, d.payment_ref.trim(), start, until, decision, order.id, org,
        order.amount_fen, org, org, old?.revision || '', actor.id),
    db.prepare(savePlan + `
      EXISTS (SELECT 1 FROM billing_orders WHERE id=? AND organization_id=? AND decision_id=? AND status='paid')
    ` + replacePlan).bind(org, order.plan, until, decision, now, order.id, org, decision),
    record(db, org, actor.id, 'confirm', order.id, {
      plan: order.plan, months: order.months, amount_fen: order.amount_fen, start, until
    }, now, decision)
  ]);
  return paid.meta.changes === 1 ? json({ ok: true, service_until: until }) : conflict();
}

export async function onRequestPost({ request, env }) {
  const { user, error } = await access(request, env);
  if (error) return error;
  const d = await body(request);
  if (!validText(d?.organization_id, 128, true)) return json({ error: '缺少企业信息' }, 400);
  const now = new Date().toISOString();
  try {
    switch (d.action) {
      case 'suspend':
      case 'resume': return await setCompanyStatus(env.DB, user, d, now);
      case 'set_plan': return await setPlan(env.DB, user, d, now);
      case 'confirm':
      case 'reject': return await decide(env.DB, user, d, now);
      default: return json({ error: '不支持该操作' }, 400);
    }
  } catch (err) {
    return billingError(err);
  }
}
