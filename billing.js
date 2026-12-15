const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

const monthlyPrices = { basic: 199, team: 399 };
const planNames = { basic: '基础版', team: '团队版' };

const planDescriptions = {
  basic: '适合小型团队，侧重批次管理、质检档案和溯源二维码。',
  team: '面向多人协作，计划增加成员名额、批量导出和报告附件。'
};

export function renderBilling(card, user) {
  if (user?.role !== 'owner') return;
  card.innerHTML = `
    <div class="card-head">
      <div><div class="card-title">套餐与续费</div><div class="card-sub">当前使用体验版</div></div>
      <button class="button" type="button">申请开通 / 续费</button>
    </div>
    <div class="billing-plans">${Object.keys(planNames).map(key => `
      <div class="billing-plan">
        <div class="billing-plan-name">${planNames[key]}</div>
        <div class="billing-plan-price">¥${monthlyPrices[key]} / 月</div>
        <div class="billing-plan-note">${planDescriptions[key]}</div>
      </div>`).join('')}
    </div>
    <div class="billing-disclaimer">以上为参考方案。目前两档可用功能相同，申请不会改变权限或产生费用。</div>`;
  card.querySelector('button').onclick = () => openBilling(user);
}

export function openBilling(user) {
  if (user?.role !== 'owner') {
    alert('只有企业管理员可以申请套餐开通或续费。');
    return;
  }

  document.querySelector('#billing-overlay')?.remove();
  document.body.insertAdjacentHTML('beforeend', `
    <div class="modal-backdrop" id="billing-overlay">
      <form class="modal billing-modal" id="billing-form">
        <div class="billing-modal-head">
          <div><div class="eyebrow">SUBSCRIPTION</div><h2>套餐开通 / 续费</h2></div>
          <button class="billing-close" type="button" aria-label="关闭" id="billing-close">×</button>
        </div>
        <p>选择套餐并生成申请单。当前为课程项目原型，在线支付尚未接入，不会扣款。</p>
        <div class="form-grid">
          <div class="field">
            <label for="billing-plan">套餐</label>
            <select name="plan" id="billing-plan">
              ${Object.keys(planNames).map(key =>
                `<option value="${key}">${planNames[key]} · ${monthlyPrices[key]} 元/月（参考价）</option>`
              ).join('')}
            </select>
          </div>
          <div class="field">
            <label for="billing-months">申请时长</label>
            <select name="months" id="billing-months">
              <option value="1">1 个月</option>
              <option value="3">3 个月</option>
              <option value="6">6 个月</option>
              <option value="12">12 个月</option>
            </select>
          </div>
          <div class="field full">
            <label>申请企业</label>
            <input value="${escapeHtml(user.organization)}" readonly>
          </div>
          <div class="field full">
            <label>联系邮箱</label>
            <input value="${escapeHtml(user.email)}" readonly>
          </div>
        </div>
        <div class="billing-total"><span>参考金额（不含折扣）</span><strong id="billing-total" aria-live="polite"></strong></div>
        <div class="billing-notice">价格为课程方案参考价，正式上线前需确认。复制后请自行发给项目负责人确认。申请单仅保存在本机剪贴板，不会提交订单或扣款。</div>
        <div class="form-actions">
          <button type="button" class="button secondary" id="billing-cancel">取消</button>
          <button class="button" type="submit">复制套餐申请单</button>
        </div>
      </form>
    </div>`);

  const overlay = document.querySelector('#billing-overlay');
  const form = document.querySelector('#billing-form');
  const plan = document.querySelector('#billing-plan');
  const months = document.querySelector('#billing-months');
  const total = document.querySelector('#billing-total');
  const updateTotal = () => {
    total.textContent = `¥${monthlyPrices[plan.value] * Number(months.value)}`;
  };
  updateTotal();
  plan.addEventListener('change', updateTotal);
  months.addEventListener('change', updateTotal);
  const close = () => overlay.remove();
  document.querySelector('#billing-close').onclick = close;
  document.querySelector('#billing-cancel').onclick = close;
  overlay.addEventListener('click', event => {
    if (event.target === overlay) close();
  });

  form.onsubmit = async event => {
    event.preventDefault();
    const price = monthlyPrices[plan.value];
    const duration = Number(months.value);
    if (!Object.hasOwn(monthlyPrices, plan.value) || ![1, 3, 6, 12].includes(duration)) return;
    const request = [
      '菜签通套餐开通/续费申请',
      `企业　${String(user.organization).replace(/[\r\n]+/g, ' ')}`,
      `管理员邮箱：${user.email}`,
      `套餐：${planNames[plan.value]}`,
      `时长：${duration} 个月`,
      `参考金额：¥${price * duration}（¥${price}/月；方案参考价）`,
      '备注：请先联系确认正式价格和付款方式；此申请不代表已付款。'
    ].join('\n');

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(request);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = request;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        const copied = document.execCommand('copy');
        textarea.remove();
        if (!copied) throw new Error('clipboard unavailable');
      }
      close();
      alert('申请单已复制，请发给项目负责人确认。未扣款。');
    } catch {
      prompt('请手动复制申请单并交给项目负责人', request);
    }
  };
}
