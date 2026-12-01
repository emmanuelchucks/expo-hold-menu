import { Platform, processColor } from "react-native";
import type {
  AndroidIcon,
  HoldMenuAction,
  HoldMenuActionEntry,
  HoldMenuActionSection,
  HoldMenuColorTokens,
  HoldMenuConfig,
  HoldMenuLabels,
  HoldMenuReactionsConfig,
  HoldMenuTheme,
} from "./types";
import type {
  NativeActionItemRecord,
  NativeColorSet,
  NativeMenuPayload,
  NativeSectionRecord,
  NativeThemeRecord,
} from "./native/HoldMenuNativeView";

export interface FrozenHoldCallbacks {
  actions: Map<string, () => void>;
  onSelectEmoji?: ((emoji: string) => void) | undefined;
  onMorePress?: (() => void) | undefined;
}

export interface NormalizedMenu {
  payload: NativeMenuPayload;
  callbacks: FrozenHoldCallbacks;
  isEmpty: boolean;
  sections: HoldMenuActionSection[];
  reactions: HoldMenuReactionsConfig | null;
}

function isSection(entry: HoldMenuActionEntry): entry is HoldMenuActionSection {
  return "items" in entry;
}

export function normalizeSections(entries: readonly HoldMenuActionEntry[] | undefined): HoldMenuActionSection[] {
  if (!entries || entries.length === 0) return [];
  const sections: HoldMenuActionSection[] = [];
  let loose: HoldMenuAction[] = [];

  const flushLoose = () => {
    if (loose.length > 0) {
      sections.push({ id: `__default_${sections.length}`, items: loose });
      loose = [];
    }
  };

  for (const entry of entries) {
    if (isSection(entry)) {
      flushLoose();
      if (entry.items.length > 0) {
        sections.push({ id: entry.id, title: entry.title, items: [...entry.items] });
      }
    } else {
      loose.push(entry);
    }
  }
  flushLoose();
  return sections;
}

function serializeAndroidIcon(
  icon: AndroidIcon | undefined,
): Pick<NativeActionItemRecord, "androidIconKind" | "androidIconName" | "androidIconFont" | "mirrorInRTL"> {
  if (icon === undefined) return {};
  if (typeof icon === "string") {
    return { androidIconKind: "builtin", androidIconName: icon, mirrorInRTL: false };
  }
  if ("symbol" in icon) {
    return {
      androidIconKind: "symbol",
      androidIconName: icon.symbol,
      androidIconFont: icon.fontFamily,
      mirrorInRTL: icon.mirrorInRTL ?? false,
    };
  }
  return {
    androidIconKind: "drawable",
    androidIconName: icon.drawable,
    mirrorInRTL: icon.mirrorInRTL ?? false,
  };
}

function omitNullish<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null) {
      out[k] = v;
    }
  }
  return out as Partial<T>;
}

function serializeColorSet(set: Partial<HoldMenuColorTokens> | undefined): NativeColorSet | undefined {
  if (!set) return undefined;
  const convert = (val: HoldMenuColorTokens[keyof HoldMenuColorTokens] | undefined) => {
    if (val === undefined) return undefined;
    if (Platform.OS === "android") {
      const processed = processColor(val);
      return typeof processed === "number" ? processed : undefined;
    }
    return val;
  };
  const result = omitNullish({
    surface: convert(set.surface),
    surfaceBorder: convert(set.surfaceBorder),
    text: convert(set.text),
    secondaryText: convert(set.secondaryText),
    destructive: convert(set.destructive),
    highlight: convert(set.highlight),
    reactionSelected: convert(set.reactionSelected),
    separator: convert(set.separator),
    scrim: convert(set.scrim),
  }) as NativeColorSet;
  return Object.keys(result).length > 0 ? result : undefined;
}

export function mergeThemes(
  base?: HoldMenuTheme,
  override?: Partial<HoldMenuTheme>,
): HoldMenuTheme | undefined {
  if (!base && !override) return undefined;
  return {
    ...base,
    ...override,
    colors: {
      light: { ...base?.colors?.light, ...override?.colors?.light },
      dark: { ...base?.colors?.dark, ...override?.colors?.dark },
    },
    backdrop: { ...base?.backdrop, ...override?.backdrop },
    radii: { ...base?.radii, ...override?.radii },
    typography: { ...base?.typography, ...override?.typography },
    haptics: { ...base?.haptics, ...override?.haptics },
    motion: { ...base?.motion, ...override?.motion },
  };
}

function serializeTheme(
  theme: HoldMenuTheme | undefined,
  androidIconFont: string | undefined,
): NativeThemeRecord | undefined {
  if (!theme && !androidIconFont) return undefined;
  return omitNullish({
    colorScheme: theme?.colorScheme ?? "system",
    androidDynamicColor: theme?.androidDynamicColor ?? true,
    lightColors: serializeColorSet(theme?.colors?.light),
    darkColors: serializeColorSet(theme?.colors?.dark),
    backdropKind: theme?.backdrop?.kind ?? "platform",
    iosBlurStyle: theme?.backdrop?.iosBlurStyle ?? "systemUltraThinMaterial",
    androidBlurRadius: theme?.backdrop?.androidBlurRadius ?? 24,
    panelRadius: theme?.radii?.panel,
    barRadius: theme?.radii?.bar,
    fontFamily: theme?.typography?.fontFamily,
    titleSize: theme?.typography?.titleSize,
    subtitleSize: theme?.typography?.subtitleSize,
    emojiSize: theme?.typography?.emojiSize,
    maxFontSizeMultiplier: theme?.typography?.maxFontSizeMultiplier ?? 2.0,
    hapticsEnabled: theme?.haptics?.enabled ?? true,
    openMs: theme?.motion?.openMs ?? 300,
    closeMs: theme?.motion?.closeMs ?? 200,
    touchMs: theme?.motion?.touchMs ?? 120,
    androidIconFont: androidIconFont ?? "",
  }) as NativeThemeRecord;
}

export function normalizeMenu(params: {
  config: HoldMenuConfig;
  token: number;
  theme?: HoldMenuTheme | undefined;
  labels: HoldMenuLabels;
  androidIconFont?: string | undefined;
}): NormalizedMenu {
  const { config, token, theme, labels, androidIconFont } = params;
  const sections = normalizeSections(config.actions);
  const reactions = config.reactions ?? null;

  const callbacks: FrozenHoldCallbacks = {
    actions: new Map(),
    onSelectEmoji: reactions ? (emoji) => reactions.onSelect({ kind: "emoji", emoji }) : undefined,
    onMorePress: reactions?.onMorePress,
  };

  const seenIds = new Set<string>();
  const nativeSections: NativeSectionRecord[] = sections.map((sec) => {
    const items = sec.items.map((item) => {
      if (__DEV__ && seenIds.has(item.id)) {
        console.warn(
          `[expo-hold-menu] Duplicate action id "${item.id}" across menu sections; action ids must be unique.`,
        );
      }
      seenIds.add(item.id);
      if (!item.disabled) {
        callbacks.actions.set(item.id, item.onPress);
      }
      return omitNullish({
        id: item.id,
        title: item.title,
        subtitle: item.subtitle,
        iosIcon: item.icon?.ios,
        ...serializeAndroidIcon(item.icon?.android),
        destructive: item.role === "destructive",
        disabled: item.disabled === true,
        checked: item.checked === true,
      }) as NativeActionItemRecord;
    });
    return sec.title !== undefined
      ? { id: sec.id, title: sec.title, items }
      : { id: sec.id, items };
  });

  const nativeReactions = reactions
    ? {
        emojis: [...reactions.emojis],
        selected: reactions.selected ? [...reactions.selected] : [],
        moreButton: reactions.moreButton ?? "none",
        hasMoreCallback: reactions.onMorePress !== undefined,
      }
    : null;

  const hasActions = nativeSections.some((s) => s.items.length > 0);
  const hasReactions =
    nativeReactions !== null &&
    (nativeReactions.emojis.length > 0 || nativeReactions.moreButton !== "none");

  const reactWithPrefix = labels.reactWith("").trim();
  const reactionLabels = nativeReactions
    ? nativeReactions.emojis.map((emoji) => labels.reactWith(emoji))
    : [];

  const serializedTheme = serializeTheme(theme, androidIconFont);
  // Omit nullish optional fields instead of passing `null` so Expo Modules Swift Record
  // decoding never hits FieldRequiredException on optional `@Field` properties.
  const payload: NativeMenuPayload = {
    token,
    sections: nativeSections,
    ...(nativeReactions !== null ? { reactions: nativeReactions } : {}),
    ...(serializedTheme !== undefined ? { theme: serializedTheme } : {}),
    labels: {
      closeMenu: labels.closeMenu,
      moreEmoji: labels.moreEmoji,
      reactWithPrefix: reactWithPrefix.length > 0 ? reactWithPrefix : "React with",
      reactionLabels,
    },
  };

  return {
    payload,
    callbacks,
    isEmpty: !hasActions && !hasReactions,
    sections,
    reactions,
  };
}
