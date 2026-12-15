import { json, uid, body } from '../../_auth.js';
import { authorize, commitChange, batchConflict } from '../../_records.js';

export async function onRequestPost({ request, env, params }) {
  const { user, error } = await authorize(request, env, 'owner');
  if (error) return error;
  const data = await body(request);
  const count = data?.inspection_count;
  if (!Number.isSafeInteger(count) || count < 1) {
    return json({ error: '请刷新审核中心，核对本批次的全部质检记录后再发布' }, 409);
  }

  // 最终结果不可改写。检查所有记录，包括没有选择对外展示的记录。
  const token = uid() + uid();
  const update = env.DB.prepare(`
    UPDATE batches SET status='published',public_token=?,updated_at=CURRENT_TIMESTAMP
    WHERE id=? AND organization_id=? AND status='submitted'
      AND (SELECT COUNT(*) FROM inspections i
           WHERE i.batch_id=batches.id AND i.organization_id=batches.organization_id)=?
      AND NOT EXISTS (
        SELECT 1 FROM inspections i WHERE i.batch_id=batches.id
          AND i.organization_id=batches.organization_id AND i.result IS NOT 'pass'
      )
  `).bind(token, params.id, user.organization_id, count);
  const ok = await commitChange(env.DB, update, user, 'publish', 'batch', params.id, { inspection_count: count });
  if (!ok) {
    return batchConflict(env.DB, user, params.id, '批次或质检记录有变化，请刷新核对。全部样品合格后才能发布');
  }
  return json({ ok: true, public_url: new URL('/?token=' + token, request.url).href });
}
