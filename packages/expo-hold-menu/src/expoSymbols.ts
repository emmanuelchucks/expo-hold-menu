export type SymbolLoader = (
  name: string,
  size: number,
  color: string,
) => Promise<{ uri: string } | null | undefined | number>;

declare const require: (id: string) => { unstable_getMaterialSymbolSourceAsync?: SymbolLoader };

/**
 * expo-symbols' Material Symbol renderer, or `null` without the package. It's an optional peer, as for
 * Expo Router's `md` icons, so only apps that use `md` need it; Metro treats this guarded require as optional.
 */
export function expoSymbolsLoader(): SymbolLoader | null {
  try {
    return require("expo-symbols").unstable_getMaterialSymbolSourceAsync ?? null;
  } catch {
    return null;
  }
}
