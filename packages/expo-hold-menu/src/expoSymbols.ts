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
 * `md` icons, so only apps that use `md` need it; Metro bundles an `import()` inside `try` as optional.
 */
export function loadSymbolRenderer(): Promise<SymbolLoader | string> {
  let imported: Promise<unknown>;
  try {
    imported = import("expo-symbols");
  } catch (error) {
    // Expo's native `import()` throws at once, rather than rejecting, for a module that isn't in the bundle.
    imported = Promise.reject(error);
  }
  return imported.then(
    (module) => {
      const symbols = module as ExpoSymbols;
      return (
        symbols.getMaterialSymbolSourceAsync ??
        symbols.unstable_getMaterialSymbolSourceAsync ??
        "<HoldMenu.ItemIcon md> needs getMaterialSymbolSourceAsync from expo-symbols, and this version of expo-symbols has none"
      );
    },
    (error: unknown) =>
      `<HoldMenu.ItemIcon md> needs expo-symbols on Android (npx expo install expo-symbols expo-font), and it couldn't be imported: ${String(error)}`,
  );
}
