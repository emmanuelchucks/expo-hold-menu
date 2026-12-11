import { createElement, StrictMode } from "react";
import { registerRootComponent } from "expo";
import { App } from "./src/App";

registerRootComponent(() => createElement(StrictMode, null, createElement(App)));
