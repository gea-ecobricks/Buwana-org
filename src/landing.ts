import type { Language, Texts } from "./language.ts";

/** An app in the landing page's grid. Its wording is in `texts/`. */
type ListedApp = {
  name: keyof Texts["apps"];
  icon: string;
  clientId: string;
  /** For apps whose login doesn't start on 1.0's login page. Null if they only log in from a phone. */
  login?: string | null;
};

// Every app still logs in through 1.0. Change an app's links here on the day it moves to 2.0.
const BUWANA_1 = "https://buwana.ecobricks.org";

const APPS: ListedApp[] = [
  { name: "AirBuddy", icon: "airbuddy.svg", clientId: "airb_ca090536efc8" },
  { name: "Bearthen", icon: "bearthen.svg", clientId: "bear_5f01f9bc243d" },
  { name: "Buwana", icon: "buwana.webp", clientId: "buwana_mgr_001" },
  { name: "EarthCal", icon: "earthcal.webp", clientId: "ecal_7f3da821d0a54f8a9b58" },
  { name: "GoBrik", icon: "gobrik.webp", clientId: "gbrk_f2c61a85a4cd4b8b89a7" },
  { name: "HopeTurtles", icon: "hopeturtles.webp", clientId: "hope_8fc3caabded4" },
  {
    name: "Learning",
    icon: "learning.webp",
    clientId: "lear_a30d677a7b08",
    login: "https://learning.ecobricks.org/login/index.php",
  },
  { name: "Wrangler", icon: "wrangler.svg", clientId: "wran_cf5edf033a3c", login: null },
];

/** Until 2.0 has its own account page. */
export const oldProfile = (language: Language) => `${BUWANA_1}/${language}/edit-profile.php`;

/** 1.0 has its login and sign-up pages in the same seven languages. */
export function listApps(language: Language, texts: Texts) {
  const pages = `${BUWANA_1}/${language}`;
  return APPS.map(({ name, icon, clientId, login }) => ({
    name,
    icon,
    ...texts.apps[name],
    login: login === undefined ? `${pages}/login.php?app=${clientId}` : login,
    signUp: `${pages}/signup-1.php?app=${clientId}`,
  }));
}
