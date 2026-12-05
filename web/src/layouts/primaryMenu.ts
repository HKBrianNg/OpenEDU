// client/src/layouts/primaryMenu.ts
//
// Web 版菜单单一数据源，结构对齐 desktop/src/layouts/primaryMenu.ts：
//   primaryMenu → 顶部菜单 / 首页卡片 / 分类页卡片 / 路由归属
// 不再通过 XxxManager.register() 在运行时收集入口。

export type SubModule = {
  /** 例：sub.english.wordbank → english.menu.wordbank.title/desc */
  i18nPrefix: string;
  icon: string;
  cardGradient: string;
  route: string;
  /** 同一功能页的兼容路径，例如 /calendar ↔ /dashboard/my-calendar */
  aliases?: string[];
  roles?: string[];
};

export type MenuItem = {
  /** 例：card.books → 顶部菜单短文案；home.card.books.title → 首页卡片 */
  i18nPrefix: string;
  icon: string;
  cardGradient: string;
  route: string;
  children: SubModule[];
  roles?: string[];
};

/** 首页卡片点击后打开系统介绍页；首页本身仍保持 '/'，顶栏不受影响。 */
export const SYSTEM_INFO_ROUTE = '/about';

/** 系统介绍页的下一级：功能列表（Web / Desktop 对照）。 */
export const SYSTEM_FEATURES_ROUTE = '/about/features';

/** 首页卡片专用路由：其余菜单项保持原 route。 */
export function homeCardRoute(item: MenuItem): string {
  return item.i18nPrefix === 'card.home' ? SYSTEM_INFO_ROUTE : item.route;
}

export type AccessUser = { role?: string } | null | undefined;

/** 当前用户拥有的角色：未登录只有 guest；登录后至少有 user，admin 再叠加 admin。 */
export function currentRoles(user: AccessUser, isAuthenticated = Boolean(user)): Set<string> {
  const roles = new Set<string>();
  if (!isAuthenticated) {
    roles.add('guest');
    return roles;
  }
  roles.add('user');
  if (user?.role) roles.add(user.role);
  return roles;
}

/** roles 为空表示所有人可用；否则命中任意一个角色即可。 */
export function canAccess(
  roles: string[] | undefined,
  user: AccessUser,
  isAuthenticated = Boolean(user),
): boolean {
  if (!roles || roles.length === 0) return true;
  const current = currentRoles(user, isAuthenticated);
  return roles.some((role) => current.has(role));
}

/** 同时过滤顶层菜单和子项，返回新数组，不修改 primaryMenu。 */
export function filterMenuByAccess(
  list: MenuItem[],
  user: AccessUser,
  isAuthenticated = Boolean(user),
): MenuItem[] {
  return list
    .filter((item) => canAccess(item.roles, user, isAuthenticated))
    .map((item) => ({
      ...item,
      children: item.children.filter((child) => canAccess(child.roles ?? item.roles, user, isAuthenticated)),
    }));
}

/** 路由对应的角色要求：子项显式 roles 优先，否则继承顶层菜单；未知路由保持公开。 */
export function routeAccessRoles(route: string): string[] | undefined {
  const path = route.replace(/\/+$/, '') || '/';
  // 首页始终是公开入口（未登录时从这里进入登录页）
  if (path === '/') return undefined;
  for (const item of primaryMenu) {
    if (item.route === path) return item.roles;
    const child = item.children.find(
      (entry) => entry.route === path || entry.aliases?.includes(path),
    );
    if (child) return child.roles ?? item.roles;
  }
  // 管理后台即使没有出现在菜单里，也不能被普通用户直达
  if (path === '/admin' || path.startsWith('/admin/')) return ['admin'];
  return undefined;
}

/** 直达链接 / Tab 恢复时的角色校验。 */
export function canAccessRoute(
  route: string,
  user: AccessUser,
  isAuthenticated = Boolean(user),
): boolean {
  return canAccess(routeAccessRoles(route), user, isAuthenticated);
}

export const primaryMenu: MenuItem[] = [
  {
    i18nPrefix: 'card.home',
    icon: '🏠',
    cardGradient: 'linear-gradient(135deg, #43e97b 0%, #38f9d7 100%)',
    route: '/',
    children: [],
  },
  {
    i18nPrefix: 'card.dashboard',
    icon: '📊',
    cardGradient: 'linear-gradient(135deg, #43e97b 0%, #38f9d7 100%)',
    route: '/dashboard',
    roles: ['user'],
    children: [
      {
        i18nPrefix: 'sub.dashboard.learningResults',
        icon: '🏆',
        cardGradient: 'linear-gradient(135deg, #f7971e 0%, #ffd200 100%)',
        route: '/dashboard/learning-results',
      },
      {
        i18nPrefix: 'sub.dashboard.myCalendar',
        icon: '📅',
        cardGradient: 'linear-gradient(135deg, #a18cd1 0%, #fbc2eb 100%)',
        route: '/dashboard/my-calendar',
        aliases: ['/calendar'],
      },
    ],
  },
  {
    i18nPrefix: 'card.sports',
    icon: '🏆',
    cardGradient: 'linear-gradient(135deg, #96c93d 0%, #00b09b 100%)',
    route: '/sports',
    children: [
      {
        i18nPrefix: 'sub.sports.video',
        icon: '🏅',
        cardGradient: 'linear-gradient(135deg, #96c93d 0%, #00b09b 100%)',
        route: '/sports/video',
      },
      {
        i18nPrefix: 'sub.sports.wechat',
        icon: '📱',
        cardGradient: 'linear-gradient(135deg, #36d1dc 0%, #5b86e5 100%)',
        route: '/sports/wechat',
      },
    ],
  },
  {
    i18nPrefix: 'card.chinese',
    icon: '✍️',
    cardGradient: 'linear-gradient(135deg, #cb2d3e 0%, #ef473a 100%)',
    route: '/chinese',
    children: [
      {
        i18nPrefix: 'sub.chinese.writing',
        icon: '✍️',
        cardGradient: 'linear-gradient(135deg, #cb2d3e 0%, #ef473a 100%)',
        route: '/chinese/writing',
      },
    ],
  },
  {
    i18nPrefix: 'card.english',
    icon: '🔤',
    cardGradient: 'linear-gradient(135deg, #4b6cb7 0%, #182848 100%)',
    route: '/english',
    children: [
      {
        i18nPrefix: 'sub.english.wordbank',
        icon: '🔤',
        cardGradient: 'linear-gradient(135deg, #4b6cb7 0%, #182848 100%)',
        route: '/english/englishword',
      },
      {
        i18nPrefix: 'sub.english.300',
        icon: '💬',
        cardGradient: 'linear-gradient(135deg, #2193b0 0%, #6dd5ed 100%)',
        route: '/english/basic300',
      },
      {
        i18nPrefix: 'sub.english.video',
        icon: '🎬',
        cardGradient: 'linear-gradient(135deg, #8e2de2 0%, #4a00e0 100%)',
        route: '/english/video',
      },
      {
        i18nPrefix: 'sub.english.short',
        icon: '🗣️',
        cardGradient: 'linear-gradient(135deg, #ff512f 0%, #dd2476 100%)',
        route: '/english/englishshorts',
      },
    ],
  },
  {
    i18nPrefix: 'card.science',
    icon: '🔬',
    cardGradient: 'linear-gradient(135deg, #f7971e 0%, #ffd200 100%)',
    route: '/science',
    children: [
      {
        i18nPrefix: 'sub.science.knowledge',
        icon: '📚',
        cardGradient: 'linear-gradient(135deg, #f7971e 0%, #ffd200 100%)',
        route: '/science/knowledge',
      },
      {
        i18nPrefix: 'sub.science.encyclopedia',
        icon: '🌏',
        cardGradient: 'linear-gradient(135deg, #11998e 0%, #38ef7d 100%)',
        route: '/science/encyclopedia',
      },
    ],
  },
  {
    i18nPrefix: 'card.music',
    icon: '🎵',
    cardGradient: 'linear-gradient(135deg, #f093fb 0%, #f5576c 100%)',
    route: '/music',
    children: [
      {
        i18nPrefix: 'sub.music.cnNursery',
        icon: '🧸',
        cardGradient: 'linear-gradient(135deg, #f093fb 0%, #f5576c 100%)',
        route: '/music/cn-nursery',
      },
      {
        i18nPrefix: 'sub.music.cnPop',
        icon: '🎤',
        cardGradient: 'linear-gradient(135deg, #fa709a 0%, #fee140 100%)',
        route: '/music/cn-pop',
      },
      {
        i18nPrefix: 'sub.music.enNursery',
        icon: '🐣',
        cardGradient: 'linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)',
        route: '/music/en-nursery',
      },
      {
        i18nPrefix: 'sub.music.enPop',
        icon: '🎧',
        cardGradient: 'linear-gradient(135deg, #a18cd1 0%, #fbc2eb 100%)',
        route: '/music/en-pop',
      },
    ],
  },
  {
    i18nPrefix: 'card.games',
    icon: '🎮',
    cardGradient: 'linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)',
    route: '/games',
    children: [
      {
        i18nPrefix: 'sub.games.checkers',
        icon: '♟️',
        cardGradient: 'linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)',
        route: '/games/checkers',
      },
      {
        i18nPrefix: 'sub.games.doushouqi',
        icon: '🐯',
        cardGradient: 'linear-gradient(135deg, #fa709a 0%, #fee140 100%)',
        route: '/games/jungle',
      },
      {
        i18nPrefix: 'sub.games.tictactoe',
        icon: '⭕',
        cardGradient: 'linear-gradient(135deg, #a18cd1 0%, #fbc2eb 100%)',
        route: '/games/tictactoe',
      },
      {
        i18nPrefix: 'sub.games.mahjong',
        icon: '🀄',
        cardGradient: 'linear-gradient(135deg, #11998e 0%, #38ef7d 100%)',
        route: '/games/tilematching',
      },
      {
        i18nPrefix: 'sub.games.xiangqi',
        icon: '♟️',
        cardGradient: 'linear-gradient(135deg, #30cfd0 0%, #330867 100%)',
        route: '/games/xiangqi',
      },
    ],
  },
  {
    i18nPrefix: 'card.books',
    icon: '📚',
    cardGradient: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
    route: '/books',
    // 桌面「书籍」就是国际幼稚园课程，只有一个子功能：
    // 体育短片属于 /sports，不放在这里。
    children: [
      {
        i18nPrefix: 'sub.books.kindergarten',
        icon: '📖',
        cardGradient: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
        route: '/books/kindergarten',
      },
    ],
  },
];

export const NAV_ROUTES = new Set(primaryMenu.map((item) => item.route));

const MODULE_NS_MAP: Record<string, string> = {
  dashboard: 'dashboard',
  sports: 'sports',
  chinese: 'chinese',
  english: 'english',
  science: 'science',
  music: 'music',
  games: 'games',
  books: 'books',
};

/** sub.english.wordbank → english.menu.wordbank */
export function buildSubKey(i18nPrefix: string): string {
  if (!i18nPrefix.startsWith('sub.')) return i18nPrefix;
  const parts = i18nPrefix.split('.');
  if (parts.length < 3) return i18nPrefix;
  const module = parts[1];
  const feature = parts.slice(2).join('.');
  return `${MODULE_NS_MAP[module] ?? module}.menu.${feature}`;
}

export function subTitleKey(i18nPrefix: string): string {
  return `${buildSubKey(i18nPrefix)}.title`;
}

/** 顶栏短文案：先取 card.*，没有再退回 home.card.*.title */
export function navLabel(prefix: string, t: (key: string) => string): string {
  const short = t(prefix);
  if (short !== prefix) return short;
  const longKey = `home.${prefix}.title`;
  const long = t(longKey);
  return long !== longKey ? long : prefix;
}

/** 当前路径属于哪个顶层菜单（子路由返回父级路由） */
export function parentRouteOf(path: string): string | undefined {
  const direct = primaryMenu.find((item) => item.route === path);
  if (direct) return direct.route;
  const hit = primaryMenu.find((item) =>
    item.children.some((child) => child.route === path || child.aliases?.includes(path)),
  );
  return hit?.route;
}

export function isNavRoute(path: string): boolean {
  return NAV_ROUTES.has(path);
}
