import { json, current } from './_auth.js';
import { isPlatformAdmin } from './_platform.js';

export async function onRequestGet({ request, env }) {
  const u = await current(request, env);
  return u ? json({ user: { id: u.id, email: u.email, organization: u.organization, role: u.role,
    platform_admin: await isPlatformAdmin(env.DB, u) } })
    : json({ user: null }, 401);
}
