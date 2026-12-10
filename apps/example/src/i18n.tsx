import { createContext, useContext } from "react";

export type LocaleCode = "en" | "fr";

export interface CopyTable {
  reply: string;
  copy: string;
  pin: string;
  unpin: string;
  edit: string;
  delete: string;
  moreEmoji: string;
  showMenu: string;
}

const TABLES: Record<LocaleCode, CopyTable> = {
  en: {
    reply: "Reply",
    copy: "Copy",
    pin: "Pin",
    unpin: "Unpin",
    edit: "Edit",
    delete: "Delete",
    moreEmoji: "More emoji",
    showMenu: "Show menu",
  },
  fr: {
    reply: "Répondre",
    copy: "Copier",
    pin: "Épingler",
    unpin: "Détacher",
    edit: "Modifier",
    delete: "Supprimer",
    moreEmoji: "Plus d'émojis",
    showMenu: "Afficher le menu",
  },
};

const LocaleContext = createContext<LocaleCode>("en");

export const LocaleProvider = LocaleContext.Provider;

export function useCopy(): CopyTable {
  const locale = useContext(LocaleContext);
  return TABLES[locale];
}
