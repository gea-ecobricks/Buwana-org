/** An app in the landing page's grid, with 1.0's wording. */
type ListedApp = {
  name: string;
  slogan: string;
  about: string;
  icon: string;
  /** Left out for apps that only log in from a phone. */
  login?: string;
  signUp: string;
};

// Every app still logs in through 1.0. Change an app's links here on the day it moves to 2.0.
const LOGIN = "https://buwana.ecobricks.org/en/login.php?app=";
const SIGN_UP = "https://buwana.ecobricks.org/en/signup-1.php?app=";

export const LISTED_APPS: ListedApp[] = [
  {
    name: "AirBuddy",
    slogan: "Know your air",
    about:
      "The home for airBuddy devices, data and dashboards: your home air management and tracking portal.",
    icon: "airbuddy.svg",
    login: `${LOGIN}airb_ca090536efc8`,
    signUp: `${SIGN_UP}airb_ca090536efc8`,
  },
  {
    name: "Bearthen",
    slogan: "Read the Earthen way.",
    about: "Read books the Earthen way.",
    icon: "bearthen.svg",
    login: `${LOGIN}bear_5f01f9bc243d`,
    signUp: `${SIGN_UP}bear_5f01f9bc243d`,
  },
  {
    name: "Buwana",
    slogan: "Easy, awesome and green authentication for your regenerative app.",
    about:
      "Create an awesome registration and login system for your regenerative app using the Buwana App Manager. Set up your sign-up flow, customize graphics, and track and manage your users.",
    icon: "buwana.webp",
    login: `${LOGIN}buwana_mgr_001`,
    signUp: `${SIGN_UP}buwana_mgr_001`,
  },
  {
    name: "EarthCal",
    slogan: "Sync your moments with Earthen Cycles",
    about:
      "EarthCal is a circular calendar that connects with Earthen cycles. Use our app to manage and sync your events with the cycles of the moon, the planets and the earth.",
    icon: "earthcal.webp",
    login: `${LOGIN}ecal_7f3da821d0a54f8a9b58`,
    signUp: `${SIGN_UP}ecal_7f3da821d0a54f8a9b58`,
  },
  {
    name: "GoBrik",
    slogan: "Track your plastic and build with purpose.",
    about:
      "GoBrik is an ecological platform that lets you log your plastic, track your plastic transition, and build with ecobricks.",
    icon: "gobrik.webp",
    login: `${LOGIN}gbrk_f2c61a85a4cd4b8b89a7`,
    signUp: `${SIGN_UP}gbrk_f2c61a85a4cd4b8b89a7`,
  },
  {
    name: "HopeTurtles",
    slogan: "Connecting humans to humans one turtle at a time.",
    about:
      "HopeTurtles is a last-mile, regenerative humanitarian technology initiative. It helps collective action reach humans in need across oceans and borders, powered by open-source hardware and earthen design principles.",
    icon: "hopeturtles.webp",
    login: `${LOGIN}hope_8fc3caabded4`,
    signUp: `${SIGN_UP}hope_8fc3caabded4`,
  },
  {
    name: "Learning",
    slogan: "A platform for regenerative learning.",
    about:
      "The Global Ecobrick Alliance's regenerative course platform, used by our global trainer network to list, share and manage learning experiences.",
    icon: "learning.webp",
    login: "https://learning.ecobricks.org/login/index.php",
    signUp: `${SIGN_UP}lear_a30d677a7b08`,
  },
  {
    name: "Wrangler",
    slogan: "Human to Human Hope Delivery.",
    about: "Manage your hope turtles and bales. Log in from the Android app.",
    icon: "wrangler.svg",
    signUp: `${SIGN_UP}wran_cf5edf033a3c`,
  },
];
