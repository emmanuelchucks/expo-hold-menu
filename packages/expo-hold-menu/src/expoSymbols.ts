export type SymbolLoader = (
  name: string,
  size: number,
  color: string,
) => Promise<{ uri: string } | null | undefined | number>;

type ExpoSymbols = {
  getMaterialSymbolSourceAsync?: SymbolLoader;
  unstable_getMaterialSymbolSourceAsync?: SymbolLoader;
};

/**
 * expo-symbols' Material Symbol renderer, or why there's none. It's an optional peer, as for Expo Router's
 * `md` icons, so only apps that use `md` need it; Metro bundles an `import()` with a rejection handler as optional.
 */
export function loadSymbolRenderer(): Promise<SymbolLoader | string> {
  return import("expo-symbols").then(
    (module) => {
      const symbols = module as unknown as ExpoSymbols;
      return (
        symbols.getMaterialSymbolSourceAsync ??
        symbols.unstable_getMaterialSymbolSourceAsync ??
        "<HoldMenu.ItemIcon md> needs getMaterialSymbolSourceAsync from expo-symbols, and this version of expo-symbols has none"
      );
    },
    (error: unknown) =>
      `<HoldMenu.ItemIcon md> needs expo-symbols on Android (npx expo install expo-symbols), and it couldn't be imported: ${String(error)}`,
  );
}
