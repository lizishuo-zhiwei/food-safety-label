import { json, body } from '../../_auth.js';
import { authorize, commitChange, batchConflict, validText } from '../../_records.js';

export async function onRequestPost({ request, env, params }) {
  const { user, error } = await authorize(request, env, 'owner');
  if (error) return error;
  const d = await body(request);
  if (!validText(d?.reason, 200, true) || !validText(d.public_token, 256, true)) {
    return json({ error: '请刷新批次并填写撤回原因（最多 200 字）' }, 400);
  }
  const update = env.DB.prepare(
    "UPDATE batches SET status='submitted',public_token=NULL,updated_at=CURRENT_TIMESTAMP " +
    "WHERE id=? AND organization_id=? AND status='published' AND public_token=?"
  ).bind(params.id, user.organization_id, d.public_token);
  const ok = await commitChange(env.DB, update, user, 'withdraw', 'batch', params.id, { reason: d.reason.trim() });
  if (!ok) return batchConflict(env.DB, user, params.id, '当前链接已变化，请刷新核对');
  return json({ ok: true });
}
