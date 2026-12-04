import pkg from '../../package.json';

// logo 旁显示的数据版本：以 .env 的 VITE_DATA_VERSION 为准，未配置时回退 package.json
const DATA_VERSION = import.meta.env.VITE_DATA_VERSION || pkg.version;

export const APP_CONFIG = {
  version: `v${DATA_VERSION}`
};
