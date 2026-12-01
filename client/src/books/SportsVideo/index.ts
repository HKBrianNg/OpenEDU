// client/src/books/SportsVideo/index.ts

import React from 'react';
import BookManager from '../../utils/BookManager';
import type { BookEntry } from '../../utils/BookManager';
import SportsVideo from './SportsVideo';

const WeChatSportsVideo = () => React.createElement(SportsVideo, { dataFile: 'dataWeChat.json' });

const sportsVideoEntry: BookEntry = {
  id: 'SportsVideo',
  title: (t: (key: string) => string) => t('sportsVideo.title'),
  description: (t: (key: string) => string) => t('sportsVideo.description'),
  icon: '🏅',
  category: 'sports',
  order: 1,
  component: SportsVideo,
};

const sportsWeChatEntry: BookEntry = {
  id: 'SportsVideoWeChat',
  title: (t: (key: string) => string) => t('sportsVideo.wechatTitle'),
  description: (t: (key: string) => string) => t('sportsVideo.wechatDescription'),
  icon: '📱',
  category: 'sports',
  order: 2,
  component: WeChatSportsVideo,
};

BookManager.register(sportsVideoEntry);
BookManager.register(sportsWeChatEntry);

export default SportsVideo;
