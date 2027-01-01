import { LANGUAGES, type Language } from "./language.ts";

/** Every country and territory in ISO 3166-1. 1.0 knows them by the same codes (`iso_alpha_2`). */
const COUNTRIES =
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(
    " ",
  );

/** The languages someone can call their own, beyond the seven that the pages come in. */
const SPOKEN =
  "af am ar as az be bg bn bs ca ceb cs cy da de el en eo es et eu fa fi fil fr ga gl gu ha he hi hr hu hy id ig ilo is it ja jv ka kk km kn ko ku ky lo lt lv mg mi mk ml mn mr ms mt my ne nl no ny om or pa pl ps pt qu ro ru rw sd si sk sl sm sn so sq sr st su sv sw ta te tg th ti tk tn to tr ts uk ur uz vi wo xh yo zh zu".split(
    " ",
  );

export type Choice = { code: string; name: string };

const byName = (language: string) => {
  const { compare } = new Intl.Collator(language);
  return (a: Choice, b: Choice) => compare(a.name, b.name);
};

/** A language's name in that language, such as Bahasa Indonesia. */
export const nativeName = (code: string) =>
  new Intl.DisplayNames(code, { type: "language" }).of(code) ?? code;

const spoken = SPOKEN.map((code) => ({ code, name: nativeName(code) })).sort(byName("en"));

const countries = new Map(
  LANGUAGES.map(({ code: language }) => {
    const names = new Intl.DisplayNames(language, { type: "region" });
    const list = COUNTRIES.map((code) => ({ code, name: names.of(code) ?? code }));
    return [language, list.sort(byName(language))];
  }),
);

export const listCountries = (language: Language): Choice[] => countries.get(language) ?? [];
export const listLanguages = (): Choice[] => spoken;

export const isCountry = (code: string) => COUNTRIES.includes(code);
export const isSpoken = (code: string) => SPOKEN.includes(code);

/** The emojis of 1.0's sign-up, in its groups. Each is in one group only. */
export const EARTHLINGS = {
  mammals:
    "🐶 🐺 🦊 🐱 🐯 🦁 🐮 🐷 🐵 🦍 🦧 🦇 🐻 🐨 🐼 🦘 🦡 🦨 🦥 🦦 🦣 🦌 🦬 🐐 🐑 🐎 🫏 🐪 🐫 🦙 🦒 🦓 🐘 🐖 🐄 🐂".split(
      " ",
    ),
  marine: "🐬 🐳 🐋 🐟 🐠 🐡 🦈 🐙 🦑 🦐 🦀 🪼".split(" "),
  reptiles: "🐸 🐊 🦎 🐍 🐢 🦕 🦖".split(" "),
  birds: "🐦 🐔 🐧 🕊️ 🦅 🦆 🦢 🦉 🦜 🪶".split(" "),
  insects: "🐝 🐞 🦋 🐛 🦗 🪲 🪳 🦟 🪰 🪱".split(" "),
  plants: "🌱 🌿 ☘️ 🍀 🎋 🌵 🌴 🌲 🌳 🪴 🪹 🪺".split(" "),
  humans:
    "🧑 🧒 🧓 👩 👨 👧 👦 🧕 🧔 👮 🕵️ 💂 🧙 🧝 🧛 🧟 🧞 🧜 🧚 🧑‍🚀 🧑‍🔬 🧑‍🌾 🧑‍🏫 🧑‍🎨 🧑‍🚒 🧑‍🍳 🧑‍⚖️ 🧑‍💻 🧑‍🔧 🧑‍🏭".split(
      " ",
    ),
};

export const isEarthling = (emoji: string) => Object.values(EARTHLINGS).flat().includes(emoji);
