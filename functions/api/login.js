import { json, passwordHash, body, createSession, signedIn } from './_auth.js';
import { isPlatformAdmin } from './_platform.js';

export async function onRequestPost({ request, env }) {
  const d = await body(request);
  if (typeof d?.email !== 'string' || d.email.length > 254 ||
      typeof d.password !== 'string' || !d.password || d.password.length > 128) {
    return json({ error: '请填写邮箱和密码' }, 400);
  }
  const row = await env.DB.prepare(
    "SELECT u.id,u.email,u.password_hash,m.role,o.name AS organization " +
    "FROM users u JOIN memberships m ON m.user_id=u.id JOIN organizations o ON o.id=m.organization_id " +
    "WHERE u.email=? COLLATE NOCASE AND u.status='active' AND o.status='active'"
  ).bind(d.email.trim()).first();
  const [salt, hash] = (row?.password_hash || '').split(':');
  if (!hash || await passwordHash(d.password, salt) !== hash) {
    return json({ error: '邮箱或密码不正确，或账号不可用' }, 401);
  }
  const token = await createSession(row.id, env);
  return signedIn({ id: row.id, email: row.email, organization: row.organization, role: row.role,
    platform_admin: await isPlatformAdmin(env.DB, row) }, token);
}
