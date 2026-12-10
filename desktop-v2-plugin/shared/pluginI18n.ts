export type PluginLocale = 'zh-CN' | 'zh-TW' | 'en';

export type PluginTranslate = (key: string, fallback?: string) => string;

export interface PluginMessages {
  'zh-CN': Record<string, string>;
  'zh-TW': Record<string, string>;
  en: Record<string, string>;
}

export type LocalizedText = Partial<Record<PluginLocale, string>>;

export function localizeManifestText(
  locale: PluginLocale,
  values: LocalizedText | undefined,
  fallback: string,
): string {
  return values?.[locale] ?? values?.['zh-CN'] ?? fallback;
}

export function createPluginTranslator(
  locale: PluginLocale,
  messages: PluginMessages,
  platformT?: PluginTranslate,
): PluginTranslate {
  return (key, fallback) => {
    const localized = messages[locale]?.[key];
    if (localized) return localized;

    const platformValue = platformT?.(key);
    const zhFallback = messages['zh-CN'][key];
    if (platformValue && platformValue !== key && platformValue !== zhFallback) {
      return platformValue;
    }

    return zhFallback ?? fallback ?? key;
  };
}
