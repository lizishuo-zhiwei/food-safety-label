import { json, uid, sha, passwordHash, body, createSession, signedIn } from '../_auth.js';

export async function onRequestPost({ request, env }) {
  const d = await body(request);
  if (typeof d?.token !== 'string' || !d.token || d.token.length > 256 ||
      typeof d.password !== 'string' || d.password.length < 10 || d.password.length > 128) {
    return json({ error: '请核对邀请链接和密码长度' }, 400);
  }
  const hash = await sha(d.token);
  const invite = await env.DB.prepare(`
    SELECT i.organization_id,i.email,i.role,o.name AS organization FROM invitations i
    JOIN organizations o ON o.id=i.organization_id
    WHERE i.token_hash=? AND i.accepted_at IS NULL AND i.expires_at>? AND o.status='active'
  `).bind(hash, new Date().toISOString()).first();
  const expired = () => json({ error: '邀请已过期、被撤销或已使用' }, 410);
  if (!invite) return expired();

  const id = uid(), salt = uid();
  const digest = salt + ':' + await passwordHash(d.password, salt);
  // 在同一事务里复核有效期。失效的邀请无法提供必填邮箱，整组写入回滚。
  try {
    const token = await createSession(id, env, [
      env.DB.prepare(`
        INSERT INTO users(id,email,password_hash) VALUES(?,(
          SELECT i.email FROM invitations i JOIN organizations o ON o.id=i.organization_id
          WHERE i.token_hash=? AND i.accepted_at IS NULL AND o.status='active'
          AND i.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
        ),?)
      `).bind(id, hash, digest),
      env.DB.prepare('INSERT INTO memberships(organization_id,user_id,role) VALUES(?,?,?)')
        .bind(invite.organization_id, id, invite.role),
      env.DB.prepare('UPDATE invitations SET accepted_at=CURRENT_TIMESTAMP WHERE token_hash=?').bind(hash),
      env.DB.prepare(`
        INSERT INTO audit_events(id,organization_id,actor_user_id,action,entity_type,entity_id,details_json)
        VALUES(?,?,?,'accept_invitation','user',?,?)
      `).bind(uid(), invite.organization_id, id, id, JSON.stringify({ role: invite.role }))
    ]);
    return signedIn({ id, email: invite.email, organization: invite.organization, role: invite.role }, token);
  } catch (error) {
    if (/NOT NULL constraint failed: users\.email/i.test(error.message)) return expired();
    if (/UNIQUE constraint failed: users\.email/i.test(error.message)) {
      return json({ error: '此邮箱已注册，请登录或联系企业管理员' }, 409);
    }
    throw error;
  }
}
