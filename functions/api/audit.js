import { json } from './_auth.js';
import { authorize } from './_records.js';

export async function onRequestGet({ request, env }) {
  const { user, error } = await authorize(request, env, 'owner', 'viewer');
  if (error) return error;
  const { results = [] } = await env.DB.prepare(`
    SELECT a.action,a.entity_type,a.created_at,
      CASE WHEN ?='owner' THEN a.entity_id END AS entity_id,
      CASE WHEN ?='owner' THEN a.details_json END AS details_json,
      CASE WHEN ?='owner' THEN u.email END AS actor_email
    FROM audit_events a LEFT JOIN memberships m
      ON m.organization_id=a.organization_id AND m.user_id=a.actor_user_id
    LEFT JOIN users u ON u.id=m.user_id
    WHERE a.organization_id=? ORDER BY a.created_at DESC,a.rowid DESC LIMIT 100
  `).bind(user.role, user.role, user.role, user.organization_id).all();
  return json({ events: results });
}
