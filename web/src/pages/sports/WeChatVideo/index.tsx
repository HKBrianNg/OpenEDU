// client/src/pages/sports/WeChatVideo/index.tsx
//
// desktop 同样把 YouTube / 微信视频号拆成两个页面；Web 共用一个组件，
// 这里只负责把数据源切到 dataWeChat.json。

import React from 'react';
import SportsVideo from '../SportVideo/SportsVideo';

type Props = { onExit?: () => void };

const WeChatVideo: React.FC<Props> = (props) => (
  <SportsVideo {...props} dataFile="dataWeChat.json" />
);

export default WeChatVideo;
