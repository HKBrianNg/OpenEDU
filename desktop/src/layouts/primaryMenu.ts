// desktop/src/layouts/primaryMenu.ts

export type SubModule = {
  i18nPrefix: string;
  icon: string;
  cardGradient: string;
  route: string;
  aliases?: string[];
  roles?: string[];
};

export type MenuItem = {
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
  // 首页始终是公开入口（未登录时从这里打开登录弹窗）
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

const menuList: MenuItem[] = [
  {
    i18nPrefix: 'card.home',
    icon: '🏠',
    cardGradient: 'linear-gradient(135deg, #6ea8fe, #3d7fdf)',
    route: '/',
    children: []
  },
  {
    i18nPrefix: 'card.dashboard',
    icon: '📊',
    cardGradient: 'linear-gradient(135deg, #2ee6c8, #1cd0b0)',
    route: '/dashboard',
    roles: ['user'],
    children: [
      {
        i18nPrefix: 'sub.dashboard.learningResults',
        icon: '📈',
        cardGradient: 'linear-gradient(135deg, #2ee6c8, #1cd0b0)',
        route: '/dashboard/learning-results',
      },
      {
        i18nPrefix: 'sub.dashboard.myCalendar',
        icon: '📅',
        cardGradient: 'linear-gradient(135deg, #2ee6c8, #1cd0b0)',
        route: '/dashboard/my-calendar',
      }
    ]
  },
  {
    i18nPrefix: 'card.sports',
    icon: '🏆',
    cardGradient: 'linear-gradient(135deg, #62d857, #28a745)',
    route: '/sports',
    children: [
      {
        i18nPrefix: 'sub.sports.video',
        icon: '🏅',
        cardGradient: 'linear-gradient(135deg,#62d857,#28a745)',
        route: '/sports/video',
      },
      {
        i18nPrefix: 'sub.sports.wechat',
        icon: '📱',
        cardGradient: 'linear-gradient(135deg, #07c160, #06ad56)',
        route: '/sports/wechat',
      }
    ]
  },
  {
    i18nPrefix: 'card.chinese',
    icon: '✍️',
    cardGradient: 'linear-gradient(135deg, #ed4337, #c62828)',
    route: '/chinese',
    children: [
      {
        i18nPrefix: 'sub.chinese.writing',
        icon: '✏️',
        cardGradient: 'linear-gradient(135deg,#ed4337,#c62828)',
        route: '/chinese/writing',
      }
    ]
  },
  {
    i18nPrefix: 'card.english',
    icon: '🔤',
    cardGradient: 'linear-gradient(135deg, #364e86, #203864)',
    route: '/english',
    children: [
      {
        i18nPrefix: 'sub.english.wordbank',
        icon: '🔤',
        cardGradient: 'linear-gradient(135deg, #3b5998, #274072)',
        route: '/english/englishword',
      },
      {
        i18nPrefix: 'sub.english.300',
        icon: '📖',
        cardGradient: 'linear-gradient(135deg, #4267b2, #2f4b85)',
        route: '/english/basic300',
      },
      {
        i18nPrefix: 'sub.english.video',
        icon: '🎬',
        cardGradient: 'linear-gradient(135deg, #486fbb, #32518c)',
        route: '/english/video',
      },
      {
        i18nPrefix: 'sub.english.short',
        icon: '💬',
        cardGradient: 'linear-gradient(135deg, #5078c4, #385996)',
        route: '/english/englishshorts',
      }
    ]
  },
  {
    i18nPrefix: 'card.science',
    icon: '🔬',
    cardGradient: 'linear-gradient(135deg, #ffb726, #ff8800)',
    route: '/science',
    children: [
      {
        i18nPrefix: 'sub.science.knowledge',
        icon: '📚',
        cardGradient: 'linear-gradient(135deg,#ffb726,#ff9500)',
        route: '/science/knowledge',
      },
      {
        i18nPrefix: 'sub.science.encyclopedia',
        icon: '🌍',
        cardGradient: 'linear-gradient(135deg,#ffc033,#ff9f1a)',
        route: '/science/encyclopedia',
      }
    ]
  },
  {
    i18nPrefix: 'card.music',
    icon: '🎵',
    cardGradient: 'linear-gradient(135deg, #f062b8, #d82b7e)',
    route: '/music',
    children: [
      {
        i18nPrefix: 'sub.music.cnNursery',
        icon: '🧸',
        cardGradient: 'linear-gradient(135deg,#b778d3,#d87ed0)',
        route: '/music/cn-nursery',
      },
      {
        i18nPrefix: 'sub.music.cnPop',
        icon: '🎤',
        cardGradient: 'linear-gradient(135deg,#b97cd6,#da80d3)',
        route: '/music/cn-pop',
      },
      {
        i18nPrefix: 'sub.music.enNursery',
        icon: '🐥',
        cardGradient: 'linear-gradient(135deg,#bc80d9,#dc83d6)',
        route: '/music/en-nursery',
      },
      {
        i18nPrefix: 'sub.music.enPop',
        icon: '🎧',
        cardGradient: 'linear-gradient(135deg,#bf84dc,#de87d9)',
        route: '/music/en-pop',
      }
    ]
  },
  {
    i18nPrefix: 'card.games',
    icon: '🎮',
    cardGradient: 'linear-gradient(135deg, #34b8eb, #0288d1)',
    route: '/games',
    children: [
      {
        i18nPrefix: 'sub.games.checkers',
        icon: '♟️',
        cardGradient: 'linear-gradient(135deg,#6366f1,#4f46e5)',
        route: '/games/checkers',
      },
      {
        i18nPrefix: 'sub.games.doushouqi',
        icon: '🐯',
        cardGradient: 'linear-gradient(135deg,#a855f7,#9333ea)',
        route: '/games/jungle',
      },
      {
        i18nPrefix: 'sub.games.tictactoe',
        icon: '⭕',
        cardGradient: 'linear-gradient(135deg,#c084fc,#a855f7)',
        route: '/games/tictactoe',
      },
      {
        i18nPrefix: 'sub.games.mahjong',
        icon: '🀄',
        cardGradient: 'linear-gradient(135deg,#d8b4fe,#c084fc)',
        route: '/games/tilematching',
      },
      {
        i18nPrefix: 'sub.games.xiangqi',
        icon: '♞',
        cardGradient: 'linear-gradient(135deg,#ddd6fe,#c4b5fd)',
        route: '/games/xiangqi',
      }
    ]
  },
  {
    i18nPrefix: 'card.books',
    icon: '📚',
    cardGradient: 'linear-gradient(135deg, #7b61ff, #512da8)',
    route: '/books',
    children: [
      {
        i18nPrefix: 'sub.books.kindergarten',
        icon: '📖',
        cardGradient: 'linear-gradient(135deg, #a18cd1, #7b61ff)',
        route: '/books/kindergarten',
      }
    ]
  },
  {
    i18nPrefix: 'card.admin',
    icon: '🛠️',
    cardGradient: 'linear-gradient(135deg, #1cd0b0, #089688)',
    route: '/admin',
    roles: ['admin'],
    children: [
      {
        i18nPrefix: 'sub.admin.songs',
        icon: '🎵',
        cardGradient: 'linear-gradient(135deg, #5ee8d0, #1cd0b0)',
        route: '/admin/songs',
        roles: ['admin']
      },
      {
        i18nPrefix: 'sub.admin.videos',
        icon: '🎬',
        cardGradient: 'linear-gradient(135deg, #66e0d8, #26a69a)',
        route: '/admin/videos',
        roles: ['admin']
      },
      {
        i18nPrefix: 'sub.admin.images',
        icon: '🖼️',
        cardGradient: 'linear-gradient(135deg, #70e6de, #2bb0a2)',
        route: '/admin/images',
        roles: ['admin']
      },
      {
        i18nPrefix: 'sub.admin.data',
        icon: '☁️',
        cardGradient: 'linear-gradient(135deg, #6ec8f7, #2f80ed)',
        route: '/admin/data',
        roles: ['admin']
      },
      {
        i18nPrefix: 'sub.admin.voice',
        icon: '🎙️',
        cardGradient: 'linear-gradient(135deg, #b98cf7, #7c4dff)',
        route: '/admin/voice',
        roles: ['admin']
      },
      {
        i18nPrefix: 'sub.admin.phone',
        icon: '📱',
        cardGradient: 'linear-gradient(135deg, #69d2ff, #1c7fd6)',
        route: '/admin/phone',
        roles: ['admin']
      },
      {
        i18nPrefix: 'sub.admin.oneDrive',
        icon: '☁️',
        cardGradient: 'linear-gradient(135deg, #7ec8ff, #0369a1)',
        route: '/admin/onedrive',
        roles: ['admin']
      }
    ]
  },
  {
    i18nPrefix: 'card.webAdmin',
    icon: '🌐',
    cardGradient: 'linear-gradient(135deg, #6ec8f7, #2f80ed)',
    route: '/admin/web',
    roles: ['admin'],
    children: [
      {
        i18nPrefix: 'sub.admin.dbTest',
        icon: '🗄️',
        cardGradient: 'linear-gradient(135deg, #3ee0c0, #14b89a)',
        route: '/admin/dbtest',
        roles: ['admin']
      },
      {
        i18nPrefix: 'sub.admin.logs',
        icon: '📜',
        cardGradient: 'linear-gradient(135deg, #2ee6c8, #1cd0b0)',
        route: '/admin/logs',
        roles: ['admin']
      },
      {
        i18nPrefix: 'sub.admin.users',
        icon: '👥',
        cardGradient: 'linear-gradient(135deg, #4ee8c8, #18c8a8)',
        route: '/admin/users',
        roles: ['admin']
      }
    ]
  }
];

export const primaryMenu = menuList;