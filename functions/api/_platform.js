import { json, uid } from './_auth.js';

export const catalog = [
  { id: 'basic', name: '基础版', unit_fen: 19900 },
  { id: 'team', name: '团队版', unit_fen: 39900 }
];
export const durations = [1, 3, 6, 12];
export const plans = new Set(catalog.map(p => p.id));

export const adminCheck = `EXISTS (
  SELECT 1 FROM platform_admins a JOIN users u ON u.id=a.user_id
  JOIN memberships m ON m.user_id=u.id JOIN organizations o ON o.id=m.organization_id
  WHERE a.user_id=? AND u.status='active' AND m.role='owner' AND o.status='active'
)`;

// 旧库尚未执行增量建表时，保留原有企业登录能力。平台接口本身始终独立查验授权。
export async function isPlatformAdmin(db, user) {
  if (user.role !== 'owner') return false;
  try {
    // 授权前签发的企业会话不提升权限。登录成功时仅需判断新会话的导航入口。
    const row = await db.prepare('SELECT ' + adminCheck + ` AND EXISTS (
      SELECT 1 FROM platform_admins WHERE user_id=? AND granted_at<=COALESCE(?,CURRENT_TIMESTAMP)
    ) AS allowed`).bind(user.id, user.id, user.session_created_at || null).first();
    return row?.allowed === 1;
  } catch {
    return false;
  }
}

export function billingError(error) {
  if (/no such table: (?:main\.)?(platform_admins|organization_subscriptions|billing_orders|platform_events)\b/i.test(error.message)) {
    return json({ error: '套餐服务暂未启用，请联系平台管理员' }, 503);
  }
  if (/UNIQUE constraint failed: billing_orders\.payment_ref/i.test(error.message)) {
    return json({ error: '该收款流水号已登记，请查阅订单记录' }, 409);
  }
  if (/UNIQUE constraint failed: billing_orders\.(organization_id|id)/i.test(error.message)) {
    return json({ error: '已有申请，请刷新后查看订单' }, 409);
  }
  throw error;
}

export const conflict = () => json({ error: '状态已变化，请刷新列表后再操作' }, 409);

export function currentPlan(sub, now) {
  return sub && sub.plan !== 'trial' && sub.expires_at > now ? sub.plan : 'trial';
}

export function beijingDate(ms = Date.now()) {
  return new Date(ms + 8 * 3600000).toISOString().slice(0,10);
}

// 存储 UTC 时间点。按北京时间加自然月，落在短月时使用该月最后一天。
export function extend(start, months) {
  const offset = 8 * 3600000;
  const local = new Date(Date.parse(start) + offset);
  const day = local.getUTCDate();
  local.setUTCMonth(local.getUTCMonth() + months, 1);
  const last = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0)).getUTCDate();
  local.setUTCDate(Math.min(day, last));
  return new Date(local.getTime() - offset).toISOString();
}

export async function subscription(db, org) {
  return db.prepare('SELECT plan, expires_at, revision FROM organization_subscriptions WHERE organization_id=?')
    .bind(org).first();
}

// 为每次成功的变更写一条记录。该语句必须紧接对应的单行写入。
export function record(db, org, actor, action, order, details, now, id = uid()) {
  return db.prepare(`
    INSERT INTO platform_events(id,organization_id,actor_id,action,order_id,details,created_at)
    SELECT ?,?,?,?,?,?,? WHERE changes()=1
  `).bind(id, org, actor, action, order, JSON.stringify(details), now);
}

export const revisionMatch = `COALESCE((
  SELECT revision FROM organization_subscriptions WHERE organization_id=?
), '')=?`;

export const savePlan = `INSERT INTO organization_subscriptions
  (organization_id,plan,expires_at,revision,updated_at) SELECT ?,?,?,?,? WHERE `;
export const replacePlan = `
  ON CONFLICT(organization_id) DO UPDATE SET
    plan=excluded.plan,expires_at=excluded.expires_at,revision=excluded.revision,updated_at=excluded.updated_at`;
