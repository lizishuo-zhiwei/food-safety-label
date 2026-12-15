import { json } from './_auth.js';

const MAX_BYTES = 32 * 1024;

export async function onRequest({ request, env, next }) {
  if (!env.DB) return json({ error: '服务暂不可用，请联系管理员检查数据库配置' }, 503);
  if (request.method === 'POST') {
    const origin = request.headers.get('Origin');
    if ((origin && origin !== new URL(request.url).origin) ||
        request.headers.get('Sec-Fetch-Site') === 'cross-site') {
      return json({ error: '请从本站页面提交' }, 403);
    }
    const type = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
    if (type !== 'application/json') return json({ error: '请使用 JSON 提交' }, 415);
    if (Number(request.headers.get('Content-Length')) > MAX_BYTES) {
      return json({ error: '提交内容过长，请精简后重试' }, 413);
    }
  }
  try {
    const response = await next();
    if (!response.headers.get('content-type')?.includes('application/json')) {
      return json({ error: '接口不存在或请求方式不支持' }, 404);
    }
    return response;
  } catch (error) {
    const ref = crypto.randomUUID().slice(0, 8);
    console.error('[api]', ref, request.method, new URL(request.url).pathname, error?.name);
    return json({ error: '操作未能确认，请先刷新核对。问题编号 ' + ref }, 500);
  }
}
