const ADMIN_ENTITLEMENTS = new Set(['data-admin', 'web-admin']);

interface RoleLike {
  role?: string;
}

export function isAdminRole(user: RoleLike | null | undefined): boolean {
  return user?.role === 'admin';
}

export function isAdminSession(
  user: RoleLike | null | undefined,
  isAuthenticated: boolean | undefined,
): boolean {
  return Boolean(isAuthenticated && isAdminRole(user));
}

export function isAdminEntitlement(entitlement: string | null | undefined): boolean {
  return Boolean(entitlement && ADMIN_ENTITLEMENTS.has(entitlement));
}

function normalizeAdminRoute(route: string | null | undefined): string {
  const trimmed = String(route ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export function isAdminRoute(route: string | null | undefined): boolean {
  const path = normalizeAdminRoute(route);
  return (
    path === '/admin/data' ||
    path.startsWith('/admin/data/') ||
    path === '/admin/web' ||
    path.startsWith('/admin/web/')
  );
}

export function filterAdminRoutes(routes: string[]): string[] {
  return routes.filter((route) => !isAdminRoute(route));
}
