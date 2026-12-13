import {json,uid,passwordHash,cookie,body,createSession} from './_auth.js';

export async function onRequestPost({request,env}){
  let stage='check D1 binding';
  try{
    if(!env.DB){
      console.error('[api/register] D1 binding DB is missing');
      return json({error:'数据库未连接，请检查 Pages 的 D1 绑定（变量名 DB）'},503);
    }

    stage='validate input';
    const d=await body(request);
    if(!d||typeof d.company!=='string'||d.company.trim().length<2||d.company.trim().length>120||typeof d.email!=='string'||d.email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)||typeof d.password!=='string'||d.password.length<10||d.password.length>128){
      return json({error:'请填写企业名称、有效邮箱和至少 10 位密码'},400);
    }

    stage='check existing email';
    const exists=await env.DB.prepare('SELECT id FROM users WHERE email=? COLLATE NOCASE').bind(d.email.trim()).first();
    if(exists)return json({error:'该邮箱已注册，请切换到登录'},409);

    stage='hash password';
    const org=uid(),user=uid(),salt=uid();
    const password=await passwordHash(d.password,salt);

    stage='write organization and user';
    await env.DB.batch([
      env.DB.prepare('INSERT INTO organizations(id,name) VALUES(?,?)').bind(org,d.company.trim()),
      env.DB.prepare('INSERT INTO users(id,email,password_hash) VALUES(?,?,?)').bind(user,d.email.trim().toLowerCase(),`${salt}:${password}`),
      env.DB.prepare("INSERT INTO memberships(organization_id,user_id,role) VALUES(?,?,'owner')").bind(org,user)
    ]);

    stage='create login session';
    const token=await createSession(user,env);
    return new Response(JSON.stringify({user:{email:d.email.trim(),organization:d.company.trim(),role:'owner'}}),{headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','set-cookie':cookie(token,604800)}});
  }catch(e){
    console.error(`[api/register] ${stage} failed:`,e?.stack||e?.message||String(e));
    return json({error:'注册失败，请稍后重试；管理员可在 Pages 实时日志中查看具体原因'},500);
  }
}
