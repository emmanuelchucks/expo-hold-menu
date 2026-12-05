type SymbolLoader = (
  name: string,
  size: number,
  color: string,
) => Promise<{ uri: string } | null | undefined | number>;

declare const require: (id: string) => { unstable_getMaterialSymbolSourceAsync?: SymbolLoader };

let loader: SymbolLoader | null | undefined;

// `expo-symbols` is an optional peer, as for Expo Router's `md` icons: only apps that use `md` need it.
function symbolLoader(): SymbolLoader | null {
  if (loader !== undefined) return loader;
  try {
    loader = require("expo-symbols").unstable_getMaterialSymbolSourceAsync ?? null;
  } catch {
    loader = null;
  }
  if (loader === null && __DEV__) {
    console.warn(
      "[expo-hold-menu] <HoldMenu.ItemIcon md> needs expo-symbols on Android: npx expo install expo-symbols",
    );
  }
  return loader;
}

// One promise per symbol for the app's lifetime, so `use()` reads it synchronously after the first menu.
const drawn = new Map<string, Promise<string | null>>();

/** A file URI of the Material Symbol drawn white at 24 dp (the menu tints it), or `null`. */
export function materialSymbolUri(name: string): Promise<string | null> {
  let uri = drawn.get(name);
  if (uri === undefined) {
    const load = symbolLoader();
    uri =
      load === null
        ? Promise.resolve(null)
        : load(name, 24, "white").then(
            (image) => (typeof image === "object" && image !== null ? image.uri : null),
            () => null,
          );
    drawn.set(name, uri);
  }
  return uri;
}
