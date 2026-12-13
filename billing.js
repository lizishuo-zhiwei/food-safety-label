const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

const monthlyPrices = { basic: 199, team: 399 };
const planNames = { basic: '基础版', team: '团队版' };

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
              <option value="basic">基础版 · 199 元/月（方案参考价）</option>
              <option value="team">团队版 · 399 元/月（方案参考价）</option>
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
        <div class="billing-total"><span>参考金额（不含折扣）</span><strong id="billing-total">¥199</strong></div>
        <div class="billing-notice">价格为课程方案参考价，正式上线前需确认。生成申请单后请通过双方约定的联系方式发送给项目负责人；此操作不会创建订单或触发扣款。</div>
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
    const request = [
      '菜签通套餐开通/续费申请',
      `企业：${user.organization}`,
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
      alert('套餐申请单已复制。请发给项目负责人确认价格和付款方式；目前没有发生扣款。');
    } catch {
      alert('复制失败，请检查浏览器剪贴板权限后重试。');
    }
  };
}
