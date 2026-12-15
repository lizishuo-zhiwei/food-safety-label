import { esc, money, openDialog, orderBadge, plans, statuses, time } from './billing.js';

const views = {
  companies: {
    name: '入驻企业', placeholder: '企业名称、管理员邮箱或企业 ID',
    filters: { '': '全部企业', trial:'体验版', basic:'基础版有效', team:'团队版有效', due:'7 天内到期',
      expired:'套餐已过期', suspended:'已暂停' }
  },
  orders: { name:'收费订单', placeholder:'企业、邮箱、订单号或收款流水号', filters:{ '':'全部订单', ...statuses } },
  events: { name:'操作记录', placeholder:'企业、操作人邮箱或订单号' }
};
const actions = { request:'提交申请', cancel:'取消申请', confirm:'确认收款', reject:'退回申请',
  set_plan:'手动调整套餐', suspend:'暂停企业', resume:'恢复企业' };

function button(label, action, id, style = '') {
  return `<button type="button" class="text-link ${style}" data-command="${action}" data-id="${esc(id)}">${label}</button>`;
}
function line(text) {
  return `<div class="ops-muted">${esc(text)}</div>`;
}
function table(headers, rows) {
  return `<div class="table-wrap"><table><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.join('')}</tbody></table></div>`;
}

function companies(data) {
  return table(['企业与管理员','成员','当前套餐','到期时间','状态','管理'], data.rows.map(o => {
    const paused = o.status === 'platform_suspended';
    const active = o.status === 'active';
    const expired = o.expires_at && o.expires_at <= data.now;
    const due = o.expires_at && !expired && o.expires_at <= data.soon;
    const service = expired ? '体验版' : plans[o.plan] || '体验版';
    return `<tr><td><strong>${esc(o.name)}</strong>${line(o.owner_email || '管理员未登记')}</td>
      <td>${o.member_count} 人</td>
      <td>${service}${expired ? line(plans[o.plan] + ' 已过期') : ''}</td>
      <td class="${due ? 'ops-due' : ''}">${time(o.expires_at)}${due ? line('7 天内到期') : ''}</td>
      <td><span class="badge ${active ? 'green' : 'gray'}">${active ? '正常' : paused ? '已暂停' : '不可用'}</span></td>
      <td><div class="ops-actions">
        ${o.pending ? button('待核款订单','lookup',o.id) :
          active ? button('调整套餐','set_plan',o.id) : ''}
        ${o.protected ? '<span class="ops-muted">平台账号所在企业</span>' :
          paused ? button('恢复','resume',o.id) : active ? button('暂停','suspend',o.id,'ops-danger') : ''}
      </div></td></tr>`;
  }));
}

function orders(data) {
  return table(['申请企业','套餐与金额','订单号与申请时间','状态','处理'], data.rows.map(o => {
    const pending = o.status === 'pending';
    const info = o.status === 'paid' ? line('流水号 ' + o.payment_ref) + line('续至 ' + time(o.service_until))
      : line(o.reason || '');
    return `<tr><td><strong>${esc(o.name)}</strong>${line(o.email)}</td>
      <td>${money(o.amount_fen)}${line(plans[o.plan] + ' · ' + o.months + ' 个月')}</td>
      <td><code>${esc(o.id)}</code>${line(time(o.created_at))}</td>
      <td>${orderBadge(o.status)}${o.handled_at ? line(time(o.handled_at)) : ''}</td>
      <td>${pending ? `<div class="ops-actions">
        ${o.company_status === 'active' ? button('确认收款','confirm',o.id) : line('企业暂停中')}
        ${button('退回','reject',o.id,'ops-danger')}</div>` : info}</td></tr>`;
  }));
}

function events(data) {
  return table(['时间','企业','操作人','操作','详情'], data.rows.map(e => {
    let d = {};
    try { d = JSON.parse(e.details) || {}; } catch {}
    const detail = [
      d.old_plan && ('原' + plans[d.old_plan] + (d.old_until ? ' ' + time(d.old_until) : '')),
      d.plan && plans[d.plan], d.months && (d.months + ' 个月'), d.amount_fen && money(d.amount_fen),
      d.until && ('至 ' + time(d.until)), d.reason
    ].filter(Boolean).join(' · ');
    return `<tr><td>${time(e.created_at)}</td><td>${esc(e.name)}</td><td>${esc(e.email)}</td>
      <td>${esc(actions[e.action])}</td><td>${esc(detail)}${e.order_id ? line('订单号 ' + e.order_id) : ''}</td></tr>`;
  }));
}

function totals(summary) {
  const cells = [
    ['入驻企业', summary.organizations, 'companies',''],
    ['套餐有效', summary.active_plans, null, ''],
    ['7 天内到期', summary.due, 'companies','due'],
    ['待核款订单', summary.pending, 'orders','pending'],
    ['累计已核款', money(summary.paid_fen), 'orders','paid']
  ];
  return cells.map(([name,value,view,filter]) => {
    const inner = `<span>${name}</span><strong>${value}</strong>`;
    return view ? `<button type="button" data-view="${view}" data-filter="${filter}">${inner}</button>` : `<div>${inner}</div>`;
  }).join('');
}

const reasonField = label => `<label class="field">${label}<textarea name="reason" rows="3" maxlength="200" required></textarea></label>`;

function manageCompany(o, action, now, save) {
  const identity = `<p><b>${esc(o.name)}</b>　${esc(o.owner_email)}</p><p class="ops-muted">企业 ID　${esc(o.id)}</p>`;
  if (action === 'set_plan') {
    const current = o.expires_at && o.expires_at > now ? o.plan : 'trial';
    const today = time(now, true);
    const form = openDialog('调整套餐', identity + `
      <div class="form-grid"><label class="field">目标套餐
        <select name="plan">${Object.entries(plans).map(([key, name]) =>
          `<option value="${key}" ${key === current ? 'selected' : ''}>${name}</option>`).join('')}
        </select></label>
        <label class="field" data-until>到期日（北京时间当天结束）
          <input name="until" type="date" min="${today}" max="9998-12-31" value="${current !== 'trial' ? time(o.expires_at, true) : ''}">
        </label></div>
      ${reasonField('调整原因（仅平台可见）')}
      <p>手动调整立即生效，会替换现有到期时间。选择体验版将结束原套餐。此操作不计入核款金额。</p>`,
      '确认调整', data => save({action, organization_id:o.id, revision:o.revision, ...data}));
    const sync = () => {
      const trial = form.elements.plan.value === 'trial';
      form.querySelector('[data-until]').hidden = trial;
      form.elements.until.disabled = trial;
      form.elements.until.required = !trial;
    };
    form.elements.plan.onchange = sync;
    sync();
    return;
  }
  const suspend = action === 'suspend';
  openDialog(actions[action], identity + `<p class="${suspend ? 'review-warning' : ''}">${suspend ?
    '暂停后，企业成员将无法登录，公开二维码暂时无法查询。资料会保留，套餐继续计时。' :
    '恢复后，企业成员可重新登录。此前未撤回的公开二维码将恢复查询。'}</p>
    ${reasonField('操作原因（仅平台可见）')}`,
    suspend ? '确认暂停' : '确认恢复', data => save({ action, organization_id:o.id, reason:data.reason }), suspend);
}

function decideOrder(o, action, save) {
  const confirm = action === 'confirm';
  const fields = confirm ? `
    <label class="field">实收金额（元）<input name="amount" type="text" inputmode="decimal" required
      maxlength="12" placeholder="请按到账流水填写，最多两位小数"></label>
    <label class="field">收款流水号<input name="payment_ref" required maxlength="100" autocomplete="off"
      placeholder="填写唯一交易流水号"></label>
    <p>请先核实款项已经到账。确认后将记录收款并立即开通或续期，无法重复核款。</p>` :
    reasonField('退回原因（申请企业可见）');
  openDialog(actions[action], `<p><b>${esc(o.name)}</b>　${esc(o.email)}</p>
    <p class="ops-muted">订单号　${esc(o.id)}</p>
    <div class="billing-total"><span>${plans[o.plan]} · ${o.months} 个月</span><strong>${money(o.amount_fen)}</strong></div>
    ${fields}`, confirm ? '确认已到账并开通' : '退回申请', async data => {
      const payload = { action, organization_id:o.organization_id, order_id:o.id };
      if (confirm) {
        const amount = data.amount.trim();
        if (!/^\d+(\.\d{1,2})?$/.test(amount)) throw Error('请填写正确金额，最多两位小数');
        const [yuan, part = ''] = amount.split('.');
        payload.amount_fen = Number(yuan) * 100 + Number(part.padEnd(2, '0'));
        if (payload.amount_fen !== o.amount_fen) throw Error('金额不符，请先核对到账流水');
        payload.payment_ref = data.payment_ref.trim();
      } else payload.reason = data.reason;
      await save(payload);
    }, !confirm);
}

export async function renderPlatform(panel, api, notify) {
  let view = 'companies', filter = '', q = '', page = 1, version = 0, result = null;
  panel.innerHTML = `
    <header class="page-heading"><div><div class="eyebrow">菜签通运营中心</div>
      <h1>平台管理</h1><p>管理企业服务与线下收款。所有时间均为北京时间。</p></div>
      <button class="button outline" data-refresh>刷新数据</button></header>
    <div class="ops-totals" aria-label="全平台概览"></div>
    <section class="card ops-list">
      <div class="ops-bar"><nav aria-label="管理栏目">
        ${Object.entries(views).map(([key,v]) => `<button type="button" data-view="${key}">${v.name}</button>`).join('')}
      </nav>
      <form role="search"><select name="filter" aria-label="状态筛选"></select>
        <input type="search" name="q" maxlength="254" aria-label="搜索">
        <button class="button">查询</button>
      </form></div>
      <div class="ops-body" aria-live="polite"></div>
      <div class="ops-pages"></div>
    </section>`;
  const form = panel.querySelector('form');
  const list = panel.querySelector('.ops-body');
  const pager = panel.querySelector('.ops-pages');
  const metrics = panel.querySelector('.ops-totals');
  function controls() {
    panel.querySelectorAll('nav [data-view]').forEach(el => {
      el.setAttribute('aria-pressed', String(el.dataset.view === view));
    });
    const config = views[view];
    form.elements.q.value = q;
    form.elements.q.placeholder = config.placeholder;
    form.elements.filter.hidden = !config.filters;
    form.elements.filter.innerHTML = Object.entries(config.filters || {}).map(([k,name]) =>
      `<option value="${k}">${name}</option>`).join('');
    form.elements.filter.value = filter;
  }
  async function load() {
    const ticket = ++version;
    list.innerHTML = '<div class="empty">正在读取…</div>';
    pager.replaceChildren();
    result = null;
    try {
      const search = new URLSearchParams({ view, filter, q, page });
      const data = await api('/api/platform?' + search);
      if (!panel.isConnected || ticket !== version) return;
      const pages = Math.max(1, Math.ceil(data.total / data.page_size));
      if (page > pages) { page = pages; return load(); }
      result = data;
      metrics.innerHTML = totals(data.summary);
      list.innerHTML = data.rows.length ? ({companies,orders,events})[view](data) :
        `<div class="empty">${q || filter ? '没有符合条件的记录' : '暂无记录'}</div>`;
      pager.innerHTML = `<span>共 ${data.total} 条　第 ${page} / ${pages} 页</span>
        <button class="button secondary" data-move="-1" ${page <= 1 ? 'disabled' : ''}>上一页</button>
        <button class="button secondary" data-move="1" ${page >= pages ? 'disabled' : ''}>下一页</button>`;
    } catch (err) {
      if (!panel.isConnected || ticket !== version) return;
      metrics.replaceChildren();
      list.innerHTML = `<div role="alert" class="empty">${esc(err.message)}　<button class="text-link" data-refresh>重新加载</button></div>`;
    }
  }
  async function save(body) {
    await api('/api/platform', 'POST', body);
    if (!panel.isConnected) return;
    notify(actions[body.action] + '成功');
    await load();
  }
  form.onsubmit = e => {
    e.preventDefault();
    q = form.elements.q.value.trim();
    filter = form.elements.filter.value;
    page = 1;
    load();
  };
  form.elements.filter.onchange = () => form.requestSubmit();
  form.elements.q.addEventListener('search', () => { if (!form.elements.q.value) form.requestSubmit(); });
  panel.onclick = e => {
    const el = e.target.closest('button');
    if (!el) return;
    const { view: target, command, id, move } = el.dataset;
    if (target || command === 'lookup') {
      view = target || 'orders';
      q = target ? '' : id;
      filter = target ? el.dataset.filter || '' : 'pending';
      page = 1;
      controls();
      load();
    } else if (el.hasAttribute('data-refresh') || move) {
      page += Number(move || 0);
      load();
    } else if (command && result) {
      const item = result.rows.find(r => r.id === id);
      if (!item) return;
      if (view === 'orders') decideOrder(item, command, save);
      if (view === 'companies') manageCompany(item, command, result.now, save);
    }
  };
  controls();
  await load();
}
