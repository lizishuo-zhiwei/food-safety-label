import { body, json, uid } from './_auth.js';
import { authorize, validText } from './_records.js';

export async function onRequestGet({ request, env }) {
  const { user, error } = await authorize(request, env, 'owner');
  if (error) return error;
  const { results = [] } = await env.DB.prepare(`
    SELECT u.id,u.email,m.role,u.status,m.created_at
    FROM memberships m JOIN users u ON u.id=m.user_id
    WHERE m.organization_id=? ORDER BY m.created_at
  `).bind(user.organization_id).all();
  return json({ members: results });
}

export async function onRequestPost({ request, env }) {
  const { user, error } = await authorize(request, env, 'owner');
  if (error) return error;
  const d = await body(request);
  if (!validText(d?.id, 128, true) || !['disable', 'enable'].includes(d.action) || d.id === user.id) {
    return json({ error: '请指定可管理的企业成员' }, 400);
  }
  // 只恢复由企业管理员停用的账号。账号归属多家企业时，不能改变其全局状态。
  const disable = d.action === 'disable';
  const [from, to] = disable ? ['active', 'disabled_by_owner'] : ['disabled_by_owner', 'active'];
  const eventId = uid();
  const [updated] = await env.DB.batch([
    env.DB.prepare(`
      UPDATE users SET status=? WHERE id=? AND status=?
        AND EXISTS (SELECT 1 FROM memberships WHERE user_id=users.id AND organization_id=?
                    AND role IN ('operator','viewer','quality'))
        AND NOT EXISTS (SELECT 1 FROM memberships WHERE user_id=users.id AND organization_id<>?)
    `).bind(to, d.id, from, user.organization_id, user.organization_id),
    env.DB.prepare(`
      INSERT INTO audit_events(id,organization_id,actor_user_id,action,entity_type,entity_id)
      SELECT ?,?,?,?,'user',? WHERE changes()=1
    `).bind(eventId, user.organization_id, user.id, d.action, d.id),
    env.DB.prepare(`
      DELETE FROM sessions WHERE user_id=? AND EXISTS (SELECT 1 FROM audit_events WHERE id=?)
    `).bind(d.id, eventId)
  ]);
  if (updated.meta.changes !== 1) return json({ error: '成员状态已变化或不允许操作，请刷新查看' }, 409);
  return json({ ok: true });
}
