export interface PluginSlot {
  id: string;
  entitlement: string;
  icon: string;
  gradient: string;
  titleKey: string;
  descKey: string;
  route: string;
}

/** Platform core module slots. Routes and menus are always registered by desktop-v2. */
export const PLUGIN_SLOTS: PluginSlot[] = [
  {
    id: 'dashboard',
    entitlement: 'dashboard',
    icon: '📊',
    gradient: 'linear-gradient(135deg,#ffadd2,#ffd591)',
    titleKey: 'plugin.dashboard.title',
    descKey: 'plugin.dashboard.desc',
    route: '/dashboard',
  },
  {
    id: 'music',
    entitlement: 'music',
    icon: '🎵',
    gradient: 'linear-gradient(135deg,#d3adf7,#91caff)',
    titleKey: 'plugin.music.title',
    descKey: 'plugin.music.desc',
    route: '/music',
  },
  {
    id: 'english',
    entitlement: 'english',
    icon: '🔤',
    gradient: 'linear-gradient(135deg,#91caff,#87e8de)',
    titleKey: 'plugin.english.title',
    descKey: 'plugin.english.desc',
    route: '/english',
  },
  {
    id: 'chinese',
    entitlement: 'chinese',
    icon: '🀄',
    gradient: 'linear-gradient(135deg,#ffa39e,#ffd591)',
    titleKey: 'plugin.chinese.title',
    descKey: 'plugin.chinese.desc',
    route: '/chinese',
  },
  {
    id: 'games',
    entitlement: 'games',
    icon: '🎲',
    gradient: 'linear-gradient(135deg,#b7eb8f,#d9f7be)',
    titleKey: 'plugin.games.title',
    descKey: 'plugin.games.desc',
    route: '/games',
  },
  {
    id: 'books',
    entitlement: 'books',
    icon: '📚',
    gradient: 'linear-gradient(135deg,#ffd591,#ffe7ba)',
    titleKey: 'plugin.books.title',
    descKey: 'plugin.books.desc',
    route: '/books',
  },
  {
    id: 'science',
    entitlement: 'science',
    icon: '🔬',
    gradient: 'linear-gradient(135deg,#91caff,#b7eb8f)',
    titleKey: 'plugin.science.title',
    descKey: 'plugin.science.desc',
    route: '/science',
  },
  {
    id: 'sports',
    entitlement: 'sports',
    icon: '🏀',
    gradient: 'linear-gradient(135deg,#ffc069,#ffd591)',
    titleKey: 'plugin.sports.title',
    descKey: 'plugin.sports.desc',
    route: '/sports',
  },
  {
    id: 'data-admin',
    entitlement: 'data-admin',
    icon: '🗂️',
    gradient: 'linear-gradient(135deg,#adc6ff,#d3adf7)',
    titleKey: 'plugin.dataAdmin.title',
    descKey: 'plugin.dataAdmin.desc',
    route: '/admin/data',
  },
  {
    id: 'web-admin',
    entitlement: 'web-admin',
    icon: '🌐',
    gradient: 'linear-gradient(135deg,#95de64,#91caff)',
    titleKey: 'plugin.webAdmin.title',
    descKey: 'plugin.webAdmin.desc',
    route: '/admin/web',
  },
];
