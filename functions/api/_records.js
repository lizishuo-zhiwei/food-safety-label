import { uid, current, json } from './_auth.js';

export async function authorize(request, env, ...roles) {
  const user = await current(request, env);
  if (!user) return { error: json({ error: '登录已过期，请重新登录' }, 401) };
  if (roles.length && !roles.includes(user.role)) {
    return { error: json({ error: '当前角色无权执行此操作' }, 403) };
  }
  return { user };
}

export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validText(value, max, required = false) {
  if (value == null) return !required;
  return typeof value === 'string' && value.length <= max && (!required || !!value.trim());
}

// 每个操作只影响一条业务记录。紧跟其后的审计语句仅在该记录发生变更时写入。
export async function commitChange(db, statement, user, action, entity, id, details = {}) {
  const audit = db.prepare(
    'INSERT INTO audit_events(id,organization_id,actor_user_id,action,entity_type,entity_id,details_json) ' +
    'SELECT ?,?,?,?,?,?,? WHERE changes()=1'
  ).bind(uid(), user.organization_id, user.id, action, entity, id, JSON.stringify(details));
  const [change] = await db.batch([statement, audit]);
  return change.meta.changes === 1;
}

export async function batchConflict(db, user, id, message) {
  const row = await db.prepare('SELECT id FROM batches WHERE id=? AND organization_id=?')
    .bind(id, user.organization_id).first();
  return row ? json({ error: message }, 409) : json({ error: '批次不存在' }, 404);
}
