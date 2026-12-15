import { json, uid, passwordHash, body, createSession, signedIn } from './_auth.js';

export async function onRequestPost({ request, env }) {
  const d = await body(request);
  const company = typeof d?.company === 'string' ? d.company.trim() : '';
  const email = typeof d?.email === 'string' ? d.email.trim().toLowerCase() : '';
  if (company.length < 2 || company.length > 120 || /[\r\n]/.test(company) ||
      email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof d?.password !== 'string' || d.password.length < 10 || d.password.length > 128) {
    return json({ error: '请填写企业名称、有效邮箱和 10 至 128 位密码' }, 400);
  }
  const org = uid(), user = uid(), salt = uid();
  const password = await passwordHash(d.password, salt);
  try {
    const token = await createSession(user, env, [
      env.DB.prepare('INSERT INTO organizations(id,name) VALUES(?,?)').bind(org, company),
      env.DB.prepare('INSERT INTO users(id,email,password_hash) VALUES(?,?,?)')
        .bind(user, email, salt + ':' + password),
      env.DB.prepare("INSERT INTO memberships(organization_id,user_id,role) VALUES(?,?,'owner')")
        .bind(org, user)
    ]);
    return signedIn({ id: user, email, organization: company, role: 'owner' }, token);
  } catch (error) {
    if (/UNIQUE constraint failed: users\.email/i.test(error.message)) {
      return json({ error: '该邮箱已注册，请切换到登录' }, 409);
    }
    throw error;
  }
}
