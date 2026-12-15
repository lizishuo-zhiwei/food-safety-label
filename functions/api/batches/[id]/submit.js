import { json } from '../../_auth.js';
import { authorize, commitChange, batchConflict } from '../../_records.js';

export async function onRequestPost({ request, env, params }) {
  const { user, error } = await authorize(request, env, 'owner', 'operator');
  if (error) return error;

  const update = env.DB.prepare(
    "UPDATE batches SET status='submitted',public_token=NULL,updated_at=CURRENT_TIMESTAMP " +
    "WHERE id=? AND organization_id=? AND status IN ('draft','rejected')"
  ).bind(params.id, user.organization_id);
  if (!await commitChange(env.DB, update, user, 'submit', 'batch', params.id)) {
    return batchConflict(env.DB, user, params.id, '批次状态已变化，请刷新后查看');
  }
  return json({ ok: true });
}
