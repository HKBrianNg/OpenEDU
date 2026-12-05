// client/src/router/routeRegistry.tsx
//
// desktop 风格的静态路由表：path → ReactNode。
// 菜单项只有 route 字符串，页面组件在这里一次性静态挂载，没有运行时注册。

import type { ComponentType, ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLocale } from '../store/LocaleContext';
import { useTabs } from '../store/TabContext';
import { canAccessRoute, primaryMenu, type AccessUser } from '../layouts/primaryMenu';
import Category from '../pages/home/Category';
import Home from '../pages/home/index';
import SystemInfo, { SystemFeatures } from '../pages/home/SystemInfo';
import NotFound from '../pages/NotFound';

import KindergartenBooks from '../pages/books/KindergartenBooks/KindergartenBooks';
import KnowledgeBase from '../pages/science/KnowledgeBase/KnowledgeBase';
import HanziWriting from '../pages/chinese/HanziWriting/HanziWriting';
import EnglishWord from '../pages/english/EnglishWord/EnglishWord';
import BasicEnglish300 from '../pages/english/BasicEnglish300/BasicEnglish300';
import JuniorEncyclopedia from '../pages/science/JuniorEncyclopedia/JuniorEncyclopedia';
import EnglishVideo from '../pages/english/EnglishVideo/EnglishVideo';
import EnglishShorts from '../pages/english/EnglishShorts/EnglishShorts';
import SportsVideo from '../pages/sports/SportVideo/SportsVideo';
import WeChatVideo from '../pages/sports/WeChatVideo';

import MyCalendar from '../pages/dashboard/mycalendar/MyCalendar';
import LearningResults from '../pages/dashboard/learningresults/LearningResults';

import CheckerGame from '../pages/games/checkers/CheckerGame';
import JungleGame from '../pages/games/jungle/JungleGame';
import TicTacToeGame from '../pages/games/tictactoe/TicTacToeGame';
import TileMatchingGame from '../pages/games/tilematching/TileMatchingGame';
import XiangqiGame from '../pages/games/xiangqi/XiangqiGame';

import ChineseNursery from '../pages/music/ChineseNursery/ChineseNursery';
import ChinesePop from '../pages/music/ChinesePop/ChinesePop';
import EnglishNursery from '../pages/music/EnglishNursery/EnglishNursery';
import EnglishPop from '../pages/music/EnglishPop/EnglishPop';

type FeatureProps = { onExit?: () => void };
type FeatureComponent = ComponentType<FeatureProps>;

interface FeaturePageProps {
  component: FeatureComponent;
  backTo: string;
  backLabelKey: string;
}

/**
 * 功能页在 Tab 中运行：组件自带的 onExit 会关掉当前 Tab 并回到分类页。
 */
function FeaturePage({ component: Component, backTo, backLabelKey }: FeaturePageProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { closeTab } = useTabs();
  const { t } = useLocale();

  const back = () => {
    closeTab(location.pathname);
    navigate(backTo);
  };

  return (
    <div title={t(backLabelKey)} style={{ height: '100%' }}>
      <Component onExit={back} />
    </div>
  );
}

const registry: Record<string, ReactNode> = {
  '/': <Home />,
  '/about': (
    <FeaturePage component={SystemInfo} backTo="/" backLabelKey="nav.backToHome" />
  ),
  '/about/features': (
    <FeaturePage
      component={SystemFeatures}
      backTo="/about"
      backLabelKey="nav.backToSystemInfo"
    />
  ),

  // dashboard
  '/dashboard/learning-results': (
    <FeaturePage
      component={LearningResults}
      backTo="/dashboard"
      backLabelKey="nav.backToDashboard"
    />
  ),
  '/dashboard/my-calendar': (
    <FeaturePage component={MyCalendar} backTo="/dashboard" backLabelKey="nav.backToDashboard" />
  ),
  '/calendar': (
    <FeaturePage component={MyCalendar} backTo="/" backLabelKey="mycalendar.backToLobby" />
  ),

  // books —— 只有国际幼稚园课程，没有体育短片
  '/books/kindergarten': (
    <FeaturePage
      component={KindergartenBooks}
      backTo="/books"
      backLabelKey="nav.backToBooks"
    />
  ),

  // sports
  '/sports/video': (
    <FeaturePage component={SportsVideo} backTo="/sports" backLabelKey="nav.backToSports" />
  ),
  '/sports/wechat': (
    <FeaturePage component={WeChatVideo} backTo="/sports" backLabelKey="nav.backToSports" />
  ),

  // chinese
  '/chinese/writing': (
    <FeaturePage component={HanziWriting} backTo="/chinese" backLabelKey="nav.backToChinese" />
  ),

  // english
  '/english/englishword': (
    <FeaturePage component={EnglishWord} backTo="/english" backLabelKey="nav.backToEnglish" />
  ),
  '/english/basic300': (
    <FeaturePage component={BasicEnglish300} backTo="/english" backLabelKey="nav.backToEnglish" />
  ),
  '/english/video': (
    <FeaturePage component={EnglishVideo} backTo="/english" backLabelKey="nav.backToEnglish" />
  ),
  '/english/englishshorts': (
    <FeaturePage component={EnglishShorts} backTo="/english" backLabelKey="nav.backToEnglish" />
  ),

  // science
  '/science/knowledge': (
    <FeaturePage component={KnowledgeBase} backTo="/science" backLabelKey="nav.backToScience" />
  ),
  '/science/encyclopedia': (
    <FeaturePage
      component={JuniorEncyclopedia}
      backTo="/science"
      backLabelKey="nav.backToScience"
    />
  ),

  // music
  '/music/cn-nursery': (
    <FeaturePage component={ChineseNursery} backTo="/music" backLabelKey="nav.backToMusic" />
  ),
  '/music/cn-pop': (
    <FeaturePage component={ChinesePop} backTo="/music" backLabelKey="nav.backToMusic" />
  ),
  '/music/en-nursery': (
    <FeaturePage component={EnglishNursery} backTo="/music" backLabelKey="nav.backToMusic" />
  ),
  '/music/en-pop': (
    <FeaturePage component={EnglishPop} backTo="/music" backLabelKey="nav.backToMusic" />
  ),

  // games
  '/games/checkers': (
    <FeaturePage component={CheckerGame} backTo="/games" backLabelKey="nav.backToGames" />
  ),
  '/games/jungle': (
    <FeaturePage component={JungleGame} backTo="/games" backLabelKey="nav.backToGames" />
  ),
  '/games/tictactoe': (
    <FeaturePage component={TicTacToeGame} backTo="/games" backLabelKey="nav.backToGames" />
  ),
  '/games/tilematching': (
    <FeaturePage component={TileMatchingGame} backTo="/games" backLabelKey="nav.backToGames" />
  ),
  '/games/xiangqi': (
    <FeaturePage component={XiangqiGame} backTo="/games" backLabelKey="nav.backToGames" />
  ),
};

/** 命中静态表就直接返回组件；顶层菜单路径落到分类卡片墙 */
export function resolveRouteElement(
  route: string,
  user: AccessUser,
  isAuthenticated = Boolean(user),
): ReactNode {
  const path = route.replace(/\/+$/, '') || '/';
  if (!canAccessRoute(path, user, isAuthenticated)) return <NotFound />;
  if (registry[path]) return registry[path];

  const routePath = path.replace(/^\//, '');
  if (primaryMenu.some((item) => item.route === `/${routePath}`)) {
    return <Category routePath={routePath} />;
  }
  return <NotFound />;
}
