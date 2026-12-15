import { json, current } from './_auth.js';

export async function onRequestGet({ request, env }) {
  const u = await current(request, env);
  return u ? json({ user: { id: u.id, email: u.email, organization: u.organization, role: u.role } })
    : json({ user: null }, 401);
}
