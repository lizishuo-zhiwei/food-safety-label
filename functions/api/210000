const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
const uid=()=>crypto.randomUUID();
const hex=buf=>Array.from(new Uint8Array(buf),b=>b.toString(16).padStart(2,'0')).join('');
const sha=async s=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
async function passwordHash(password,salt){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:new TextEncoder().encode(salt),iterations:100000,hash:'SHA-256'},key,256))}
const cookie=(token,maxAge)=>`fs_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
async function body(req){try{return await req.json()}catch{return null}}
async function current(req,env){const token=(req.headers.get('Cookie')||'').match(/(?:^|;\s*)fs_session=([^;]+)/)?.[1];if(!token)return null;const s=await env.DB.prepare('SELECT u.id,u.email,m.organization_id,m.role,o.name AS organization FROM sessions s JOIN users u ON u.id=s.user_id JOIN memberships m ON m.user_id=u.id JOIN organizations o ON o.id=m.organization_id WHERE s.token_hash=? AND s.expires_at>? AND u.status=\'active\'').bind(await sha(token),new Date().toISOString()).first();return s||null}
async function createSession(userId,env){const raw=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join(''),expires=new Date(Date.now()+7*864e5).toISOString();await env.DB.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').bind(await sha(raw),userId,expires).run();return raw}
export {json,uid,sha,passwordHash,cookie,body,current,createSession};
