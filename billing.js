export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));
export const plans = { trial: '体验版', basic: '基础版', team: '团队版' };
export const statuses = { pending: '待核款', paid: '已核款', rejected: '已退回', cancelled: '已取消' };
export const money = fen => '¥' + (fen / 100).toLocaleString('zh-CN', {minimumFractionDigits: 2, maximumFractionDigits: 2});
export function time(value, dateOnly = false) {
  if (!value) return '—';
  const d = new Date(Date.parse(value) + 8 * 3600000);
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, dateOnly ? 10 : 16).replace('T', ' ') : '—';
}
export function orderBadge(status) {
  const color = { pending: 'amber', paid: 'green', rejected: 'red' }[status] || 'gray';
  return `<span class="badge ${color}">${esc(statuses[status])}</span>`;
}

export function openDialog(title, html, submitLabel, submit, danger = false) {
  const dialog = document.createElement('dialog');
  dialog.className = 'account-dialog';
  dialog.setAttribute('aria-label', title);
  dialog.innerHTML = `<form>
    <h2>${esc(title)}</h2>${html}
    <div class="dialog-error" role="alert"></div>
    <div class="form-actions">
      <button type="button" class="button secondary" data-back>返回</button>
      <button class="button ${danger ? 'danger-action' : ''}" type="submit">${esc(submitLabel)}</button>
    </div></form>`;
  document.body.appendChild(dialog);
  const form = dialog.querySelector('form');
  const error = dialog.querySelector('[role="alert"]');
  let busy = false;
  dialog.oncancel = e => { if (busy) e.preventDefault(); };
  dialog.onclose = () => dialog.remove();
  dialog.querySelector('[data-back]').onclick = () => dialog.close();
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error.textContent = '';
    const data = Object.fromEntries(new FormData(form));
    const enabled = form.querySelectorAll('button:enabled,input:enabled,select:enabled,textarea:enabled');
    enabled.forEach(el => el.disabled = true);
    try {
      await submit(data);
      dialog.close();
    } catch (err) {
      error.textContent = err.message;
      enabled.forEach(el => el.disabled = false);
    } finally {
      busy = false;
    }
  };
  dialog.showModal();
  return form;
}

const descriptions = {
  basic: '适合小型团队，侧重批次管理、质检和溯源二维码。',
  team: '面向多人协作，计划增加成员名额、批量导出和报告附件。'
};

function requestDialog(account, state, send) {
  const choices = state.catalog.filter(item => state.active_plan === 'trial' || item.id === state.active_plan);
  const form = openDialog('申请开通或续费', `
    <p>${esc(account.organization)} · ${esc(account.email)}</p>
    <div class="form-grid">
      <label class="field">套餐<select name="plan">${choices.map(p =>
        `<option value="${esc(p.id)}">${esc(p.name)} · ${money(p.unit_fen)}/月</option>`).join('')}</select></label>
      <label class="field">申请时长<select name="months">${state.durations.map(m =>
        `<option value="${m}">${m} 个月</option>`).join('')}</select></label>
    </div>
    <div class="billing-total"><span>申请金额</span><strong aria-live="polite"></strong></div>
    <p>提交后由平台管理员核对线下收款，本站不会自动扣款。有效期内仅支持同档续费，续期从原到期时间起算。</p>
    <button type="button" class="text-link" data-copy>复制申请单</button>`,
    '提交申请', async ({ plan, months }) => {
      await send({ action: 'request', plan, months: Number(months), expected_fen: price(),
        revision: state.subscription?.revision || '' }, '已提交申请，可在订单记录中查看进度');
    });
  const selected = () => choices.find(p => p.id === form.elements.plan.value);
  const price = () => selected().unit_fen * Number(form.elements.months.value);
  const update = () => { form.querySelector('strong').textContent = money(price()); };
  form.onchange = update;
  update();
  form.querySelector('[data-copy]').onclick = async e => {
    const button = e.currentTarget;
    const text = ['菜签通套餐申请', String(account.organization).replace(/[\n\r]+/g, ' '),
      account.email, selected().name + ' · ' + form.elements.months.value + ' 个月', money(price()),
      '申请单仅供沟通，收款情况请以实际流水为准。'].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = '已复制，仍需提交申请';
    } catch { prompt('请手动复制申请单', text); }
  };
}

export async function renderBilling(card, user, api, notify) {
  if (user?.role !== 'owner') return;
  let version = 0;
  async function reload() {
    const ticket = ++version;
    card.innerHTML = '<p class="card-sub">正在读取订单…</p>';
    try {
      const state = await api('/api/billing');
      if (!card.isConnected || version !== ticket) return;
      const { orders, subscription: sub, active_plan: active } = state;
      const pending = orders.find(o => o.status === 'pending');
      const expiry = sub?.expires_at ? (active === 'trial' ? plans[sub.plan] + ' 已于 ' + time(sub.expires_at) + ' 到期' :
        '到期时间 ' + time(sub.expires_at)) : '无固定到期时间';
      card.innerHTML = `
        <div class="card-head"><div><div class="card-title">套餐与续费</div>
          <div class="card-sub">当前使用${plans[active]} · ${esc(expiry)}</div></div>
          ${pending ? '<button class="button secondary" data-cancel>取消待核款申请</button>' :
          '<button class="button" data-request>申请开通 / 续费</button>'}
        </div>
        <div class="billing-plans">${state.catalog.map(p => `
          <div class="billing-plan"><div class="billing-plan-name">${esc(p.name)}</div>
          <div class="billing-plan-price">${money(p.unit_fen)} / 月</div>
          <div class="billing-plan-note">${esc(descriptions[p.id])}</div></div>`).join('')}</div>
        <div class="billing-disclaimer">两档现有功能相同。到期后回到体验版，保留原有记录和公开标签。所有时间均为北京时间。</div>
        <div class="bill-history"><strong>最近订单</strong><button class="text-link" data-reload>刷新进度</button></div>
        ${orders.length ? orders.map(o => `<div class="bill-row">
          <div><b>${plans[o.plan]} · ${o.months} 个月　${money(o.amount_fen)}</b>
            <div class="card-sub">${time(o.created_at)}　订单号 <code>${esc(o.id)}</code></div>
            ${o.service_until ? `<div class="card-sub">本单服务期　${time(o.service_from)} 至 ${time(o.service_until)}</div>` : ''}
            ${o.reason ? `<p class="review-warning">退回原因　${esc(o.reason)}</p>` : ''}
          </div>${orderBadge(o.status)}</div>`).join('') : '<p class="card-sub">暂无订单，提交申请后可在这里跟进。</p>'}`;
      card.querySelector('[data-reload]').onclick = reload;
      if (pending) {
        card.querySelector('[data-cancel]').onclick = () => openDialog('取消待核款申请',
          `<p>${plans[pending.plan]} · ${pending.months} 个月 · ${money(pending.amount_fen)}</p>
           <p>已线下付款请先联系平台核实。取消申请不会发起退款。</p>`, '确认取消',
          () => send({action:'cancel', order_id:pending.id}, '已取消申请'), true);
      } else {
        card.querySelector('[data-request]').onclick = () => requestDialog(user, state, send);
      }
    } catch (err) {
      if (!card.isConnected || version !== ticket) return;
      card.innerHTML = `<div class="card-title">套餐与续费</div><p role="alert">${esc(err.message)}</p>
        <button type="button" class="text-link">重新加载</button>`;
      card.querySelector('button').onclick = reload;
    }
  }
  async function send(data, message) {
    await api('/api/billing', 'POST', data);
    if (!card.isConnected) return;
    notify(message);
    await reload();
  }
  await reload();
}
