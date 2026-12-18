// 主进程系统配置：独立于内容仓库与用户档案目录，避免改路径时把配置一起搬走。
// 纯 Node 实现，Vite dev 中间件的 profileApi 也能直接复用。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface SystemConfig {
  /** img-library/openEDU 内容根目录，空串表示回落到环境变量/默认路径。 */
  contentRoot: string;
  /** 用户档案目录，空串表示回落到环境变量/默认路径。 */
  profileLocation: string;
}

export type ConfigSource = 'config' | 'env' | 'default';

export interface SystemConfigView extends SystemConfig {
  contentRootSource: ConfigSource;
  profileLocationSource: ConfigSource;
}

function configDir(): string {
  const configured = process.env.OPENEDU_SYSTEM_CONFIG_DIR?.trim();
  return configured ? path.resolve(configured) : path.join(os.homedir(), '.openedu-v2');
}

function configFile(): string {
  return path.join(configDir(), 'system-config.json');
}

function readConfig(): Partial<SystemConfig> {
  try {
    const raw = JSON.parse(fs.readFileSync(configFile(), 'utf8')) as Partial<SystemConfig>;
    return {
      contentRoot: typeof raw.contentRoot === 'string' ? raw.contentRoot : '',
      profileLocation: typeof raw.profileLocation === 'string' ? raw.profileLocation : '',
    };
  } catch {
    return {};
  }
}

function normalizeLocation(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const expanded = trimmed.startsWith('~')
    ? path.join(os.homedir(), trimmed.slice(1).replace(/^[\\/]/, ''))
    : trimmed;
  return path.resolve(expanded);
}

/** 保存时立即确认目录可用，避免把界面指向一个不存在的路径。 */
export function setSystemConfig(patch: Partial<SystemConfig>): SystemConfig {
  const current = readConfig();
  const next: SystemConfig = {
    contentRoot: normalizeLocation(patch.contentRoot ?? current.contentRoot ?? ''),
    profileLocation: normalizeLocation(patch.profileLocation ?? current.profileLocation ?? ''),
  };
  for (const [key, value] of Object.entries(next)) {
    if (!value) continue;
    try {
      fs.mkdirSync(value, { recursive: true });
    } catch {
      throw new Error(`Cannot access ${key}: ${value}`);
    }
  }
  fs.mkdirSync(configDir(), { recursive: true });
  fs.writeFileSync(configFile(), `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return next;
}

/** 优先级：系统配置 > 环境变量 > 调用方给的默认值。 */
export function getSystemConfigView(defaultContentRoot: string): SystemConfigView {
  const config = readConfig();
  const envContent = process.env.OPENEDU_CONTENT_ROOT?.trim();
  const envProfile = (process.env.PROFILE_LOCATION || process.env.VITE_PROFILE_LOCATION)?.trim();
  const defaultProfile = path.join(os.homedir(), 'OpenEDUProfiles');

  return {
    contentRoot: config.contentRoot || (envContent ? path.resolve(envContent) : defaultContentRoot),
    profileLocation: config.profileLocation || (envProfile ? normalizeLocation(envProfile) : defaultProfile),
    contentRootSource: config.contentRoot ? 'config' : envContent ? 'env' : 'default',
    profileLocationSource: config.profileLocation ? 'config' : envProfile ? 'env' : 'default',
  };
}

export function resolveContentRoot(defaultContentRoot: string): string {
  return getSystemConfigView(defaultContentRoot).contentRoot;
}

export function resolveProfileLocation(): string {
  return getSystemConfigView('').profileLocation;
}
