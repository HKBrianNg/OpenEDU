// client/src/router/routeRegistry.tsx
//
// desktop 风格的静态路由表：path → ReactNode。
// 菜单项只有 route 字符串，页面组件在这里一次性静态挂载，没有运行时注册。

import React from 'react';
import type { ComponentType, ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLocale } from '../store/LocaleContext';
import { useTabs } from '../store/TabContext';
import { primaryMenu } from '../layouts/primaryMenu';
import Category from '../components/Category';
import Home from '../pages/Home';
import NotFound from '../pages/NotFound';

import KindergartenBooks from '../books/KindergartenBooks/KindergartenBooks';
import KnowledgeBase from '../books/KnowledgeBase/KnowledgeBase';
import HanziWriting from '../books/HanziWriting/HanziWriting';
import EnglishWord from '../books/EnglishWord/EnglishWord';
import BasicEnglish300 from '../books/BasicEnglish300/BasicEnglish300';
import JuniorEncyclopedia from '../books/JuniorEncyclopedia/JuniorEncyclopedia';
import EnglishVideo from '../books/EnglishVideo/EnglishVideo';
import EnglishShorts from '../books/EnglishShorts/EnglishShorts';
import SportsVideo from '../books/SportsVideo/SportsVideo';

import MyCalendar from '../home/mycalendar/MyCalendar';
import LearningResults from '../home/learningresults/LearningResults';

import CheckerGame from '../games/checkers/CheckerGame';
import JungleGame from '../games/jungle/JungleGame';
import TicTacToeGame from '../games/tictactoe/TicTacToeGame';
import TileMatchingGame from '../games/tilematching/TileMatchingGame';
import XiangqiGame from '../games/xiangqi/XiangqiGame';

import ChineseNursery from '../music/ChineseNursery/ChineseNursery';
import ChinesePop from '../music/ChinesePop/ChinesePop';
import EnglishNursery from '../music/EnglishNursery/EnglishNursery';
import EnglishPop from '../music/EnglishPop/EnglishPop';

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

const WeChatSportsVideo: FeatureComponent = (props) => (
  <SportsVideo {...props} dataFile="dataWeChat.json" />
);

const registry: Record<string, ReactNode> = {
  '/': <Home />,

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
    <FeaturePage component={WeChatSportsVideo} backTo="/sports" backLabelKey="nav.backToSports" />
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
export function resolveRouteElement(route: string): ReactNode {
  const path = route.replace(/\/+$/, '') || '/';
  if (registry[path]) return registry[path];

  const routePath = path.replace(/^\//, '');
  if (primaryMenu.some((item) => item.route === `/${routePath}`)) {
    return <Category routePath={routePath} />;
  }
  return <NotFound />;
}
