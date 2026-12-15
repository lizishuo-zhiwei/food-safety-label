const app = document.querySelector('#app');
const roles = {owner:'企业管理员', operator:'录入员', quality:'质检员', viewer:'只读成员'};
const results = {pending:'待检', pass:'合格', fail:'不合格', inconclusive:'待复核'};
const statusNames = {draft:'草稿', submitted:'已送检', published:'已发布', rejected:'已退回'};
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let user = null, page = 'home', authMode = 'login';
let batches = [], checks = [], members = [], invitations = [], events = [];
let requestVersion = 0;
const accountChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('cqt-account') : null;

function clearAccount() {
  requestVersion++;
  user = null;
  page = 'home';
  authMode = 'login';
  batches = []; checks = []; members = []; invitations = []; events = [];
  document.querySelectorAll('.modal-backdrop, .toast, .account-dialog').forEach(el => el.remove());
  app.replaceChildren();
}

async function api(path, method = 'GET', data) {
  const account = user;
  const r = await fetch(path, {
    method, credentials: 'same-origin', cache: 'no-store',
    headers: {
      ...(account?.id ? {'X-Workspace-User': account.id} : {}),
      ...(data ? {'content-type': 'application/json'} : {})
    },
    body: data ? JSON.stringify(data) : undefined
  });
  const d = await r.json().catch(() => null);
  if (user !== account) throw Error('账号已切换，请刷新后重试');
  if (r.status === 401 && account) {
    clearAccount();
    login();
  }
  if (!r.ok || !d || typeof d !== 'object' || d.error) {
    throw Object.assign(Error(d?.error || '服务响应异常，请刷新核对操作结果'), { status: r.status });
  }
  return d;
}

function notify(s){let n=document.querySelector('.toast');n?.remove();document.body.insertAdjacentHTML('beforeend',`<div class="toast">${esc(s)}</div>`);setTimeout(()=>document.querySelector('.toast')?.remove(),2600)}

async function load() {
  const version = ++requestVersion;
  const owner = user.role === 'owner';
  const [b, q, m, i, a] = await Promise.all([
    api('/api/batches'), api('/api/inspections'),
    owner ? api('/api/members') : { members: [] },
    owner ? api('/api/invitations') : { invitations: [] },
    owner ? api('/api/audit') : { events: [] }
  ]);
  if (version !== requestVersion || !user) return false;
  const lists = [b.batches, q.inspections, m.members, i.invitations, a.events];
  if (!lists.every(Array.isArray)) throw Error('企业资料加载不完整，请稍后刷新');
  [batches, checks, members, invitations, events] = lists;
  return true;
}

async function enterWorkspace(account, changed = false) {
  clearAccount();
  user = account;
  if (changed) accountChannel?.postMessage('changed');
  app.innerHTML = '<div class="empty">正在加载企业资料…</div>';
  try {
    if (await load()) render();
  } catch (err) {
    if (user === account) showError(err.message);
  }
}

function showError(message) {
  app.innerHTML = `<div class="empty"><p role="alert">${esc(message)}</p><button class="button">重新加载</button></div>`;
  app.querySelector('button').onclick = () => location.reload();
}

async function refresh(message) {
  try {
    if (!await load()) return;
    render();
    if (message) notify(message);
  } catch (err) {
    if (user) showError((message ? message + '。' : '') + '请刷新核对最新资料。' + err.message);
  }
}

function login() {
  app.innerHTML = `<main class="login-screen"><header class="site-bar"><div class="site-bar-inner"><b>菜签通 · 企业平台</b><span>多企业食品安全管理</span></div></header><section class="login-area"><form class="login-card" id="auth"><div class="login-kicker">企业工作空间</div><div class="login-tabs"><button type="button" class="login-tab ${authMode==='register'?'active':''}" data-mode="register">注册企业</button><button type="button" class="login-tab ${authMode==='login'?'active':''}" data-mode="login">登录</button></div><h1>${authMode==='register'?'创建管理员账号':'企业账号登录'}</h1><p class="login-intro">${authMode==='register'?'注册后建立新的企业空间，企业资料和食品档案由你填写。':'请使用注册或接受邀请时设置的邮箱和密码登录。'}</p>${authMode==='register'?'<div class="field"><label>企业名称</label><input name="company" required maxlength="120" placeholder="填写企业全称"></div>':''}<div class="field"><label>邮箱</label><input name="email" type="email" required maxlength="254" placeholder="name@company.com"></div><div class="field"><label>密码${authMode==='register'?'（至少 10 位）':''}</label><input name="password" type="password" required minlength="10" maxlength="128" placeholder="${authMode==='register'?'请设置登录密码':'请输入密码'}"></div><div role="alert" id="auth-error" class="login-error"></div><button class="button login-submit">${authMode==='register'?'注册并进入工作台':'登录'}</button><div class="login-note">${authMode==='register'?'新注册者自动成为本企业管理员':'首次使用？点击上方“注册企业”创建企业管理员账号。'}</div></form></section></main>`;
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
    authMode = b.dataset.mode;
    login();
  });
  document.querySelector('#auth').onsubmit = async e => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    form.querySelectorAll('button').forEach(b => b.disabled = true);
    try {
      const result = await api('/api/' + authMode, 'POST', data);
      await enterWorkspace(result.user, true);
    } catch (err) {
      form.querySelector('#auth-error').textContent = err.message;
      form.querySelectorAll('button').forEach(b => b.disabled = false);
    }
  };
}

const nav=[['工作台','home','⌂'],['食品批次','batches','▤'],['质检档案','quality','◇'],['审核中心','review','✓'],['企业资料','settings','⚙']];
function heading(h,p,button=''){return `<div class="page-heading"><div><div class="eyebrow">食品安全管理</div><h1>${h}</h1><p>${p}</p></div>${button}</div>`}

function actionButton(action, id, text) {
  return `<button type="button" class="text-link" data-act="${action}" data-id="${esc(id)}">${text}</button>`;
}

function reviewState(items) {
  if (!items.length) return '待质检';
  if (items.some(q => q.result === 'fail')) return '不合格，禁止发布';
  if (items.some(q => q.result !== 'pass')) return '待补录结果';
  return '待管理员审核';
}

function table(rows) {
  if (!rows.length) return '<div class="empty">暂无相关批次</div>';
  const grouped = new Map();
  for (const q of checks) {
    if (!grouped.has(q.batch_id)) grouped.set(q.batch_id, []);
    grouped.get(q.batch_id).push(q);
  }
  return `<div class="table-wrap"><table><thead><tr><th>批次 / 产品</th><th>食品类别</th>
    <th>生产日期</th><th>状态</th><th>操作</th></tr></thead>
    <tbody>${rows.map(b => {
      const items = grouped.get(b.id) || [];
      const submitted = b.status === 'submitted';
      const label = submitted ? reviewState(items) : statusNames[b.status];
      const blocked = submitted && items.some(q => q.result === 'fail');
      const color = blocked ? 'red' : submitted ? 'amber' : b.status === 'published' ? 'green' : 'gray';
      const actions = [];
      if (['owner', 'operator'].includes(user.role) && ['draft','rejected'].includes(b.status)) {
        actions.push(actionButton('submit', b.id, '提交送检'));
      }
      if (submitted && user.role === 'owner') actions.push(actionButton('review', b.id, '核对与发布'));
      if (submitted && user.role === 'quality') actions.push(actionButton('inspect', b.id, '质检'));
      if (b.status === 'published' && b.public_token) {
        actions.push(actionButton('trace', b.id, '溯源二维码'));
        if (user.role === 'owner') actions.push(actionButton('withdraw', b.id, '撤回公开'));
      }
      const legacy = b.status === 'published' && (!items.length || items.some(q => q.result !== 'pass'));
      return `<tr><td><div class="batch-name">${esc(b.product_name)}</div><div class="subtext">${esc(b.lot)}</div></td>
        <td>${esc(b.category)}</td><td>${esc(b.production_date || '—')}</td>
        <td><span class="badge ${color}">${esc(label)}</span>
          ${legacy ? '<div class="subtext review-warning">历史记录需核对</div>' : ''}</td>
        <td>${actions.join('　') || '—'}</td></tr>`;
    }).join('')}</tbody></table></div>`;
}

function inspectionTable(items, editable = false) {
  if (!items.length) return '<div class="empty">暂无质检记录</div>';
  const canFinish = editable && user.role === 'quality';
  const openBatches = new Set(batches.filter(b => b.status === 'submitted').map(b => b.id));
  return `<div class="table-wrap"><table><thead><tr><th>样品编号</th><th>批次</th><th>抽样日期</th>
    <th>检测机构</th><th>结果</th><th>报告编号</th><th>发布后可见范围</th>${canFinish ? '<th>操作</th>' : ''}</tr></thead>
    <tbody>${items.map(q => `<tr><td>${esc(q.sample_code)}</td><td>${esc(q.lot)}</td>
      <td>${esc(q.sampled_at)}</td><td>${esc(q.lab_name || '—')}</td>
      <td>${esc(results[q.result] || '需核对')}</td><td>${esc(q.report_number || '—')}</td>
      <td>${q.publicly_visible === 1 ? '扫码可见' : '仅企业内部'}</td>
      ${canFinish ? '<td>' + (openBatches.has(q.batch_id) && ['pending','inconclusive'].includes(q.result)
        ? actionButton('finish', q.id, '补录结果') : '—') + '</td>' : ''}</tr>`).join('')}</tbody></table></div>`;
}

function reviewBatch(batch) {
  const items = checks.filter(q => q.batch_id === batch.id);
  const ready = items.length > 0 && items.every(q => q.result === 'pass');
  const visible = items.filter(q => q.publicly_visible === 1).length;
  const info = [
    ['企业', user.organization], ['产品', batch.product_name], ['批次', batch.lot], ['类别', batch.category],
    ['生产日期', batch.production_date], ['保质期', batch.shelf_life_days ? batch.shelf_life_days + ' 天' : ''],
    ['产地', batch.origin], ['配料', batch.ingredients]
  ];
  document.body.insertAdjacentHTML('beforeend', `<div class="modal-backdrop" id="review-modal">
    <section class="modal review-dialog" role="dialog" aria-modal="true" aria-labelledby="review-title">
      <h2 id="review-title">核对批次公开内容</h2>
      <dl class="public-fields">${info.map(([name, value]) =>
        `<div><dt>${name}</dt><dd>${esc(value || '未填写')}</dd></div>`).join('')}</dl>
      <h3>企业内部质检记录（${items.length}）</h3>${inspectionTable(items)}
      <p>${visible ? '扫码将展示其中 ' + visible + ' 条记录的抽样日期、检测机构和结果。' : '消费者将看到产品资料和“暂无公开质检记录”。'}样品编号、报告编号和备注仅供内部查看。</p>
      ${ready ? '<p>请对照原始报告确认结果，并核实以上信息可以公开。</p>' :
        '<p class="review-warning">' + reviewState(items) + '。至少录入一条记录，且所有样品合格后才能发布。</p>'}
      <div class="form-actions"><button class="button secondary" id="close-review">返回</button>
        ${ready ? '<button class="button" id="confirm-publish">确认公开并生成二维码</button>' : ''}
      </div></section></div>`);
  const modal = document.querySelector('#review-modal');
  const close = modal.querySelector('#close-review');
  close.onclick = () => modal.remove();
  close.focus();
  if (!ready) return;
  const confirmButton = modal.querySelector('#confirm-publish');
  confirmButton.onclick = async () => {
    close.disabled = confirmButton.disabled = true;
    try {
      await api('/api/batches/' + encodeURIComponent(batch.id) + '/publish', 'POST', { inspection_count: items.length });
      modal.remove();
      await refresh('已发布，可在食品批次中下载二维码');
      if (batches.some(b => b.id === batch.id && b.public_token)) showQr(batch.id);
    } catch (err) {
      modal.remove();
      alert(err.message);
      if (user) await refresh();
    }
  };
}

function settings() {
  const owner = user.role === 'owner';
  const profile = `<section class="card"><div class="card-title">${esc(user.organization)}</div>
    <div class="card-sub">${esc(user.email)} · ${esc(roles[user.role])}</div>
    ${owner ? `<div class="card-sub">账号 ID　<code>${esc(user.id)}</code>
      <button type="button" class="text-link" data-act="copy-id">复制</button></div>` : ''}</section>`;
  if (!owner) return heading('企业资料', '当前账号与所属企业') + profile;
  const actionName = { create:'新建批次', submit:'提交送检', inspect:'登记质检', finalize:'补录结果',
    disable:'停用成员', enable:'恢复成员',
    publish:'发布批次', withdraw:'撤回公开', invite:'邀请成员', cancel_invite:'取消邀请', accept_invitation:'接受邀请' };
  return heading('企业与成员', '管理套餐、成员和邀请。', '<button class="button" data-act="invite">＋　邀请成员</button>') +
    `<div class="grid-main"><section>${profile}
      <section class="card billing-card" id="billing-card">正在加载套餐信息…</section>
      <section class="card"><div class="card-title">企业成员</div>
        ${members.map(m => `<div class="activity"><div class="activity-mark">●</div>
          <div><div class="activity-title">${esc(m.email)}</div>
          <div class="activity-meta">${esc(roles[m.role])} · ${m.status === 'active' ? '正常' : '停用'}
            ${m.role === 'owner' ? '' : m.status === 'active' ? actionButton('disable', m.id, '停用')
              : m.status === 'disabled_by_owner' ? actionButton('enable', m.id, '恢复') : ''}
          </div></div></div>`).join('') || '<div class="empty">暂无成员</div>'}
      </section><section class="card"><div class="card-title">待处理邀请</div>
        ${invitations.map(i => `<div class="activity"><div class="activity-mark">↗</div>
          <div><div class="activity-title">${esc(i.email)} · ${esc(roles[i.role])}</div>
          <div class="activity-meta">有效至 ${esc(new Date(i.expires_at).toLocaleString('zh-CN'))}
          ${actionButton('cancel-invite', i.email, '取消邀请')}</div></div></div>`).join('') || '<div class="empty">暂无待处理邀请</div>'}
      </section></section>
      <aside><div class="card"><div class="card-title">最近操作记录</div>
        ${events.slice(0, 12).map(a => {
          let details = {};
          try { details = JSON.parse(a.details_json) || {}; } catch {}
          const batch = batches.find(b => b.id === (details.batch_id || a.entity_id));
          const member = a.entity_type === 'user' ? members.find(m => m.id === a.entity_id)?.email : '';
          const detail = [member, batch?.lot, details.sample_code || details.previous?.sample_code, results[details.result], details.reason].filter(Boolean).join(' · ');
          return `<div class="activity"><div class="activity-mark">✓</div>
            <div><div class="activity-title">${esc(actionName[a.action] || a.action)} ${esc(detail)}</div>
            <div class="activity-meta">${esc(a.actor_email || '历史记录')} · ${esc(a.created_at)} UTC</div></div></div>`;
        }).join('') || '<div class="empty">暂无记录</div>'}
      </div></aside></div>`;
}

function content() {
  if (page === 'platform' && user.platform_admin) {
    return '<section class="platform" id="platform-panel"><div class="empty">正在读取平台资料…</div></section>';
  }
  const pub = batches.filter(b => b.status === 'published').length;
  const submitted = batches.filter(b => b.status === 'submitted');
  const pending = submitted.length;
  if (page === 'settings') return settings();
  if (page === 'batches') {
    return heading('食品批次', '建立批次并提交送检，发布后可查看二维码。',
      ['owner','operator'].includes(user.role) ? '<button class="button" data-act="new-batch">＋　新增批次</button>' : '') +
      `<div class="card">${table(batches)}</div>`;
  }
  if (page === 'quality') {
    return heading('质检档案', '已送检的批次可新增样品。待检和待复核样品请在原记录上补录结果。',
      user.role === 'quality' && pending ? '<button class="button" data-act="new-check">＋　新增质检记录</button>' : '') +
      `<div class="card">${!pending && user.role === 'quality' ? '<p class="card-sub">暂无待检批次，请等待企业提交送检。</p>' : ''}${inspectionTable(checks, true)}</div>`;
  }
  if (page === 'review') {
    return heading('审核中心', '全部样品合格后，企业管理员可核对公开内容并发布。',
      '<button class="button secondary" data-act="refresh">刷新记录</button>') +
      `<div class="card">${table(submitted)}</div>`;
  }
  return heading('你好，'+esc(user.organization),'企业运营总览 · 数据来自你的企业空间。',user.role==='owner'||user.role==='operator'?'<button class="button" data-act="new-batch">＋　新增食品批次</button>':'')+`<div class="stats">${[['食品批次总数',batches.length,'企业自行录入'],['已发布溯源标签',pub,'消费者可扫码查看'],['送检中批次',pending,'含待检、复核与审核'],['质检档案',checks.length,'企业自行归档']].map(x=>`<div class="stat"><div class="stat-label">${x[0]}</div><div class="stat-value">${x[1]}</div><div class="stat-foot">${x[2]}</div><div class="stat-icon">◇</div></div>`).join('')}</div>
  <div class="grid-main"><section><div class="card"><div class="card-head"><div><div class="card-title">本企业食品批次</div><div class="card-sub">批次信息由企业成员填写</div></div><button class="text-link" data-page="batches">查看全部　→</button></div>${table(batches.slice(0,6))}</div><div class="card"><div class="card-title">近期质检档案</div>${checks.length?checks.slice(0,4).map(q=>`<div class="activity"><div class="activity-mark">◇</div><div><div class="activity-title">${esc(q.lot)} · ${esc(q.result)}</div><div class="activity-meta">${esc(q.lab_name)} · ${esc(q.sampled_at)}</div></div></div>`).join(''):'<div class="empty">暂无质检档案</div>'}</div></section>
  <aside><div class="card trace-card"><div class="card-title">公开溯源查询</div><div class="card-sub">审核发布后可分享批次专属链接。</div></div><div class="card"><div class="card-title">待办事项</div><div class="activity"><div class="activity-mark">✓</div><div><div class="activity-title">送检中批次</div><div class="activity-meta">${pending} 条记录</div></div></div></div></aside></div>`}

function render() {
  if (!user) return login();
  const menu = user.platform_admin ? [...nav, ['平台管理','platform','▦']] : nav;
  app.innerHTML=`<div class="shell"><header class="app-topbar"><div class="app-top-inner"><b class="app-brand">菜签通 · 企业平台</b><div class="app-account"><div><strong>${esc(user.organization)}</strong><small>${esc(user.email)} · ${esc(roles[user.role])}</small></div><button class="app-logout" id="logout">退出登录</button></div></div></header><nav class="app-nav"><div class="app-nav-inner">${menu.map(([n,k,i])=>`<button class="app-nav-item ${page===k?'active':''}" data-page="${k}"><span>${i}</span>${n}</button>`).join('')}</div></nav><main class="main"><div class="content">${content()}</div></main></div>`;
  document.querySelectorAll('[data-page]').forEach(button => button.onclick = () => {
    requestVersion++;
    page = button.dataset.page;
    if (['review', 'quality', 'batches', 'settings'].includes(page)) {
      document.querySelector('.content').innerHTML = '<div class="empty">正在读取企业资料…</div>';
      refresh();
    } else render();
  });
  document.querySelector('#logout').onclick = async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await api('/api/logout', 'POST', {});
      clearAccount();
      login();
      accountChannel?.postMessage('changed');
    } catch (err) {
      alert('未能确认退出，请重试。' + err.message);
      button.disabled = false;
    }
  };
  document.querySelectorAll('[data-act]').forEach(button => button.onclick = async () => {
    button.disabled = true;
    try {
      await act(button.dataset.act, button.dataset.id);
    } catch (err) {
      alert(err.message);
    } finally {
      button.disabled = false;
    }
  });
  const panel = document.querySelector('#platform-panel');
  if (panel && user.platform_admin) {
    const account = user;
    import('./platform.js').then(module => {
      if (panel.isConnected && account === user) return module.renderPlatform(panel, api, notify);
    }).catch(() => { panel.textContent = '平台管理暂时无法加载，请刷新重试。'; });
  }
  const card = document.querySelector('#billing-card');
  if (card && user.role === 'owner') {
    const account = user;
    import('./billing.js').then(module => {
      if (card.isConnected && account === user) return module.renderBilling(card, user, api, notify);
    }).catch(() => { card.textContent = '套餐信息暂时无法加载，请稍后刷新。'; });
  }
}

async function act(action, id) {
  if (action === 'copy-id') {
    try { await navigator.clipboard.writeText(user.id); notify('账号 ID 已复制'); }
    catch { prompt('请复制账号 ID', user.id); }
    return;
  }
  if (action === 'refresh') return refresh();
  if (action === 'new-batch') return form(false);
  if (action === 'new-check') return form(true);
  if (action === 'disable' || action === 'enable') {
    const member = members.find(m => m.id === id);
    if (!member || member.role === 'owner') return;
    const verb = action === 'disable' ? '停用' : '恢复';
    if (!confirm(verb + '成员 ' + member.email + '？该成员的已有登录会话将失效。')) return;
    await api('/api/members', 'POST', { id, action });
    return refresh('成员已' + verb);
  }
  if (action === 'invite') {
    const email = prompt('成员邮箱。重新邀请后，该邮箱在本企业的旧邀请将失效。');
    if (!email) return;
    const role = prompt('角色输入 operator（录入员）、quality（质检员）或 viewer（只读成员）', 'operator');
    if (!role) return;
    const { invitation_url } = await api('/api/invitations', 'POST', {email, role});
    prompt('邀请链接 72 小时有效，请私下发送给该成员', invitation_url);
    return refresh();
  }
  if (action === 'cancel-invite') {
    if (!confirm('取消本企业发给 ' + id + ' 的所有未使用邀请？')) return;
    await api('/api/invitations', 'POST', { action: 'cancel', email: id });
    return refresh('邀请已取消');
  }
  if (action === 'finish') {
    const record = checks.find(q => q.id === id);
    if (record) form(true, record.batch_id, record);
    return;
  }
  const batch = batches.find(b => b.id === id);
  if (!batch) return refresh();
  if (action === 'inspect') return form(true, id);
  if (action === 'trace') return showQr(id);
  if (action === 'review' && user.role === 'owner') return reviewBatch(batch);
  const base = '/api/batches/' + encodeURIComponent(id);
  if (action === 'submit') {
    await api(base + '/submit', 'POST', {});
    return refresh('已送检，等待质检员录入');
  }
  if (action === 'withdraw' && user.role === 'owner') {
    const reason = prompt('撤回批次 ' + batch.lot + ' 后，已印刷的二维码和旧链接将失效。再次发布会生成新码。请输入撤回原因（最多 200 字）。');
    if (reason === null) return;
    if (!reason.trim() || reason.length > 200) return alert('请填写 1 至 200 字的撤回原因');
    await api(base + '/withdraw', 'POST', { reason: reason.trim(), public_token: batch.public_token });
    return refresh('已撤回，旧二维码已失效');
  }
}

function showQr(id){const b=batches.find(x=>x.id===id);if(b?.status!=='published'||!b.public_token)return alert('该批次尚未审核发布，暂时没有溯源二维码');const qrFactory=window.qrcode;if(typeof qrFactory!=='function')return alert('二维码组件未加载，请刷新页面重试');const url=new URL('/',location.origin);url.searchParams.set('token',b.public_token);const publicUrl=url.toString();try{const qr=qrFactory(0,'M');qr.addData(publicUrl,'Byte');qr.make();const svg=qr.createSvgTag({cellSize:6,margin:24,scalable:true,title:{text:'菜签通批次二维码'}});document.body.insertAdjacentHTML('beforeend',`<div class="modal-backdrop" id="qr-overlay"><section class="modal" style="max-width:480px;text-align:center"><h2>${esc(b.product_name)} · 批次 ${esc(b.lot)} 二维码</h2><p>扫码查看已发布的产品溯源信息。</p><div id="qr-image" style="width:min(320px,100%);margin:16px auto"></div><input id="qr-url" value="${esc(publicUrl)}" readonly style="width:100%;font-size:12px"><div class="form-actions"><button type="button" class="button secondary" id="qr-close">关闭</button><button type="button" class="button secondary" id="qr-copy">复制链接</button><button type="button" class="button" id="qr-download">下载二维码</button></div></section></div>`);document.querySelector('#qr-image').innerHTML=svg;document.querySelector('#qr-close').onclick=()=>document.querySelector('#qr-overlay')?.remove();document.querySelector('#qr-overlay').onclick=e=>{if(e.target.id==='qr-overlay')e.currentTarget.remove()};document.querySelector('#qr-copy').onclick=async()=>{try{await navigator.clipboard.writeText(publicUrl);alert('溯源链接已复制')}catch{prompt('请复制溯源链接：',publicUrl)}};document.querySelector('#qr-download').onclick=()=>{const blob=new Blob([svg],{type:'image/svg+xml;charset=utf-8'});const objectUrl=URL.createObjectURL(blob);const link=document.createElement('a');link.href=objectUrl;link.download=(b.lot||'batch').replace(/[\\/:*?"<>|]+/g,'_')+'-二维码.svg';link.click();setTimeout(()=>URL.revokeObjectURL(objectUrl),1000)}}catch(e){console.error('[qr] generation failed',e);alert('二维码生成失败，请刷新页面后重试')}}

function form(quality, batchId, record) {
  const title = record ? '补录最终结果' : quality ? '新增质检记录' : '新增食品批次';
  const options = batches.filter(b => b.status === 'submitted');
  const choices = record ? ['pass', 'fail'] : Object.keys(results);
  const fields = quality ? `
    <div class="field"><label for="batch-id">批次编号</label>
      <select name="batch_id" id="batch-id" required ${record ? 'disabled' : ''}>
        <option value="">请选择已送检批次</option>
        ${options.map(b => `<option value="${esc(b.id)}" ${b.id === batchId ? 'selected' : ''}>${esc(b.lot)} · ${esc(b.product_name)}</option>`).join('')}
      </select></div>
    <div class="field"><label>样品编号</label><input name="sample_code" required maxlength="100"
      value="${esc(record?.sample_code)}" ${record ? 'readonly' : ''}></div>
    <div class="field"><label>抽样日期</label><input name="sampled_at" type="date" required
      value="${esc(record?.sampled_at)}" ${record ? 'readonly' : ''}></div>
    <div class="field"><label>检测机构</label><input name="lab_name" maxlength="160" value="${esc(record?.lab_name)}"></div>
    <div class="field"><label>报告编号</label><input name="report_number" maxlength="120" value="${esc(record?.report_number)}"></div>
    <div class="field"><label>结果</label><select name="result" required>
      <option value="">请选择实际结果</option>
      ${choices.map(k => `<option value="${k}">${results[k]}</option>`).join('')}</select></div>
    <div class="field full"><label><input class="visibility-check" type="checkbox" name="publicly_visible"
      ${record?.publicly_visible === 1 ? 'checked' : ''}> 允许公开抽样日期、检测机构和结果</label></div>
    <div class="field full"><label>内部备注</label><textarea name="notes" maxlength="1500">${esc(record?.notes)}</textarea></div>
    ` : `<div class="field"><label>批次编号</label><input name="lot" maxlength="100" required></div><div class="field"><label>产品名称</label><input name="product_name" maxlength="160" required></div><div class="field"><label>食品类别</label><select name="category">${['粮食加工品','食用油','乳制品','肉制品','水产制品','蛋制品','蔬菜制品','水果制品','饮料','调味品','预制菜','其他'].map(x=>`<option>${x}</option>`).join('')}</select></div><div class="field"><label>生产日期</label><input name="production_date" type="date"></div><div class="field"><label>保质期（天）</label><input name="shelf_life_days" type="number" min="1"></div><div class="field"><label>产地</label><input name="origin" maxlength="200"></div><div class="field full"><label>配料信息</label><textarea name="ingredients" maxlength="2000"></textarea></div>`;
  document.body.insertAdjacentHTML('beforeend', `<div class="modal-backdrop" id="overlay">
    <form class="modal" id="record" role="dialog" aria-modal="true" aria-labelledby="record-title">
      <h2 id="record-title">${title}</h2>
      <p>${quality ? '合格与不合格为最终结果，保存后不能直接改写。企业管理员发布后，勾选的记录才会在扫码页显示。' : '请核对批号和产品资料。发布后，这些产品信息将展示在扫码页。'}</p>
      <div class="form-grid">${fields}</div><div class="login-error" role="alert"></div>
      <div class="form-actions"><button type="button" class="button secondary" id="cancel">取消</button>
        <button class="button" type="submit">保存</button></div>
    </form></div>`);
  const overlay = document.querySelector('#overlay');
  const dialog = overlay.querySelector('form');
  overlay.querySelector('#cancel').onclick = () => overlay.remove();
  dialog.onsubmit = async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(dialog));
    if (quality) {
      data.publicly_visible = dialog.elements.publicly_visible.checked;
      if (record) {
        data.inspection_id = record.id;
        data.batch_id = record.batch_id;
      }
      if (['pass','fail'].includes(data.result)) {
        const lot = options.find(b => b.id === data.batch_id)?.lot;
        if (!confirm(`批次 ${lot}，样品 ${data.sample_code}。确认最终结果为“${results[data.result]}”？保存后不能直接改写。`)) return;
      }
    }
    dialog.querySelectorAll('button').forEach(button => button.disabled = true);
    try {
      await api(quality ? '/api/inspections' : '/api/batches', 'POST', data);
      overlay.remove();
      await refresh(quality ? '质检记录已保存' : '已建立批次');
    } catch (err) {
      dialog.querySelector('.login-error').textContent = err.message;
      dialog.querySelectorAll('button').forEach(button => button.disabled = false);
    }
  };
}

function acceptInvite(token) {
  app.innerHTML = `<main class="login-screen"><header class="site-bar"><div class="site-bar-inner"><b>菜签通 · 企业平台</b><span>企业成员邀请</span></div></header><section class="login-area"><form class="login-card invite-card" id="accept"><div class="login-kicker">成员邀请</div><h1>加入企业协作空间</h1><p class="login-intro">设置账号密码，开始协助管理食品批次与质检档案。</p><div class="field"><label>登录密码（至少 10 位）</label><input name="password" type="password" minlength="10" maxlength="128" required></div><div id="err" class="login-error"></div><button class="button login-submit">接受邀请并加入</button></form></section></main>`;
  document.querySelector('#accept').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    form.querySelector('button').disabled = true;
    try {
      const password = new FormData(form).get('password');
      const d = await api('/api/invitations/accept', 'POST', {token, password});
      history.replaceState(null, '', location.pathname);
      await enterWorkspace(d.user, true);
    } catch (err) {
      form.querySelector('#err').textContent = err.message;
      form.querySelector('button').disabled = false;
    }
  };
}

async function showPublic(token) {
  try {
    const d = await api('/api/public/batch?token=' + encodeURIComponent(token));
    const b = d.batch;
    app.innerHTML = `<main class="trace-page"><div class="trace-nav"><b>食品安全标签</b><small>公开溯源档案</small></div>
      <div class="trace-body"><section class="trace-hero">
        <h1>${esc(b.product_name)}</h1><p>${esc(b.category)} · 批次 ${esc(b.lot)}</p>
        <p>由 ${esc(b.organization)} 提供，批次更新于 ${esc(b.updated_at || '时间不详')} UTC</p>
      </section><div class="trace-grid"><section class="card"><div class="card-title">产品与批次信息</div>
        <p>企业　${esc(b.organization)}</p><p>产地　${esc(b.origin || '未填写')}</p>
        <p>生产日期　${esc(b.production_date || '未填写')}</p>
        <p>保质期　${b.shelf_life_days ? esc(b.shelf_life_days) + ' 天' : '未填写'}</p>
        <p>配料　${esc(b.ingredients || '未填写')}</p></section>
        <section class="card"><div class="card-title">公开质检记录</div>
          ${d.inspections.map(i => `<p><strong>${esc(results[i.result] || '待核实')}</strong> · ${esc(i.sampled_at)} · ${esc(i.lab_name || '机构未填写')}</p>`).join('') || '<p>暂无公开质检记录，请向企业核实。</p>'}
          <p class="card-sub">仅列出企业选择公开的样品结果。平台未核验原始报告，请向企业查询完整记录。</p>
        </section></div></div></main>`;
  } catch (err) {
    showError(err.message);
  }
}

async function start() {
  const query = new URLSearchParams(location.search);
  const invite = new URLSearchParams(location.hash.slice(1)).get('invite') || query.get('invite');
  const token = query.get('token');
  if (invite) return acceptInvite(invite);
  if (token) return showPublic(token);
  try {
    const d = await api('/api/me');
    if (d.user) await enterWorkspace(d.user);
    else login();
  } catch (err) {
    if (err.status === 401) login();
    else showError(err.message);
  }
}

if (accountChannel) accountChannel.onmessage = () => {
  if (user) {
    clearAccount();
    showError('其他标签页已切换账号，请重新加载。');
  }
};
window.addEventListener('pageshow', event => {
  if (event.persisted && user) {
    clearAccount();
    location.reload();
  }
});
window.addEventListener('hashchange', () => {
  if (location.hash.startsWith('#invite=') || document.querySelector('#accept')) {
    clearAccount();
    location.reload();
  }
});
start();
