import { json, uid, sha, body } from './_auth.js';
import { authorize } from './_records.js';

export async function onRequestGet({ request, env }) {
  const { user, error } = await authorize(request, env, 'owner');
  if (error) return error;
  const { results = [] } = await env.DB.prepare(`
    SELECT email,role,expires_at,created_at FROM invitations
    WHERE organization_id=? AND accepted_at IS NULL AND expires_at>? ORDER BY created_at DESC
  `).bind(user.organization_id, new Date().toISOString()).all();
  return json({ invitations: results });
}

export async function onRequestPost({ request, env }) {
  const { user, error } = await authorize(request, env, 'owner');
  if (error) return error;
  const d = await body(request);
  const email = typeof d?.email === 'string' ? d.email.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: '请填写有效的成员邮箱' }, 400);
  }
  const now = new Date().toISOString();
  const expire = env.DB.prepare(`
    UPDATE invitations SET expires_at=? WHERE organization_id=? AND email=? COLLATE NOCASE
    AND accepted_at IS NULL AND expires_at>?
  `).bind(now, user.organization_id, email, now);

  if (d.action === 'cancel') {
    const [result] = await env.DB.batch([
      expire,
      env.DB.prepare(`
        INSERT INTO audit_events(id,organization_id,actor_user_id,action,entity_type,entity_id)
        SELECT ?,?,?,'cancel_invite','invitation',? WHERE changes()>0
      `).bind(uid(), user.organization_id, user.id, email)
    ]);
    return result.meta.changes ? json({ ok: true }) : json({ error: '邀请已失效或已被接受，请刷新查看' }, 409);
  }

  if (!['quality', 'operator', 'viewer'].includes(d.role)) {
    return json({ error: '请选择成员角色' }, 400);
  }
  if (await env.DB.prepare('SELECT id FROM users WHERE email=? COLLATE NOCASE').bind(email).first()) {
    return json({ error: '此邮箱已注册，请使用其他成员邮箱' }, 409);
  }
  const token = uid() + uid(), expires = new Date(Date.now() + 72 * 3600e3).toISOString();
  await env.DB.batch([
    expire,
    env.DB.prepare(`
      INSERT INTO invitations(token_hash,organization_id,email,role,expires_at,created_by)
      VALUES(?,?,?,?,?,?)
    `).bind(await sha(token), user.organization_id, email, d.role, expires, user.id),
    env.DB.prepare(`
      INSERT INTO audit_events(id,organization_id,actor_user_id,action,entity_type,entity_id,details_json)
      VALUES(?,?,?,'invite','invitation',?,?)
    `).bind(uid(), user.organization_id, user.id, email, JSON.stringify({ role: d.role }))
  ]);
  return json({ invitation_url: new URL('/#invite=' + token, request.url).href, expires_at: expires }, 201);
}
