const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
const uid=()=>crypto.randomUUID();
const hex=buf=>Array.from(new Uint8Array(buf),b=>b.toString(16).padStart(2,'0')).join('');
const sha=async s=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
async function passwordHash(password,salt){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:new TextEncoder().encode(salt),iterations:100000,hash:'SHA-256'},key,256))}
const cookie=(token,maxAge)=>`fs_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

async function body(req) {
  const reader = req.body?.getReader();
  if (!reader) return null;
  try {
    let bytes = 0, text = '';
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 32 * 1024) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    const data = JSON.parse(text + decoder.decode());
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

async function current(req, env) {
  const token = (req.headers.get('Cookie') || '').match(/(?:^|;\s*)fs_session=([^;]+)/)?.[1];
  if (!token) return null;
  const account = await env.DB.prepare(
    "SELECT u.id,u.email,m.organization_id,m.role,o.name AS organization,s.created_at AS session_created_at " +
    "FROM sessions s JOIN users u ON u.id=s.user_id JOIN memberships m ON m.user_id=u.id " +
    "JOIN organizations o ON o.id=m.organization_id " +
    "WHERE s.token_hash=? AND s.expires_at>? AND u.status='active' AND o.status='active'"
  ).bind(await sha(token), new Date().toISOString()).first();
  const expected = req.headers.get('X-Workspace-User');
  if (expected && account?.id !== expected) return null;
  return account;
}

// 新账号、成员关系和首个会话一起提交，避免注册成功却收到失败提示。
async function createSession(userId, env, writes = []) {
  const raw = hex(crypto.getRandomValues(new Uint8Array(32)));
  const expires = new Date(Date.now() + 7 * 864e5).toISOString();
  const insert = env.DB.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)')
    .bind(await sha(raw), userId, expires);
  if (writes.length) await env.DB.batch([...writes, insert]);
  else await insert.run();
  return raw;
}

function signedIn(user, token) {
  return new Response(JSON.stringify({ user }), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
      'set-cookie': cookie(token, 604800) }
  });
}

export { json, uid, sha, passwordHash, cookie, body, current, createSession, signedIn };
