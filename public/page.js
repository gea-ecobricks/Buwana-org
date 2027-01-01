// Small extras for Buwana's pages. Everything needed to log in works without this file.
const root = document.documentElement;
root.classList.add("js");
const systemDark = matchMedia("(prefers-color-scheme: dark)");
const isDark = () => (root.dataset.theme ? root.dataset.theme === "dark" : systemDark.matches);

// Light and dark. The server reads the cookie, so the next page starts in the right one.
const themeSwitch = document.querySelector(".theme-switch");
const showTheme = () => themeSwitch.setAttribute("aria-checked", String(isDark()));
themeSwitch.addEventListener("click", () => {
  const theme = isDark() ? "light" : "dark";
  root.dataset.theme = theme;
  document.querySelector('meta[name="color-scheme"]').content = theme;
  for (const source of document.querySelectorAll("source[data-dark]")) {
    source.media = theme === "dark" ? "all" : "not all";
  }
  const secure = location.protocol === "https:" ? "; Secure" : "";
  // biome-ignore lint/suspicious/noDocumentCookie: the newer way doesn't work in every browser
  document.cookie = `color_mode=${theme}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  showTheme();
});
systemDark.addEventListener("change", showTheme);
showTheme();

// The settings, as on 1.0. A mouse slides the bar out, and it slides back when the mouse leaves. A
// click keeps it out until the next click on the sprocket or anywhere else.
const settings = document.querySelector(".settings");
const sprocket = settings.querySelector(".sprocket");
const gridButtons = settings.querySelectorAll(".controls [aria-controls]");
let kept = false;
let leaving;

function showGrid(button) {
  for (const other of gridButtons) {
    const grid = document.getElementById(other.getAttribute("aria-controls"));
    const wasShown = grid.classList.contains("shown");
    grid.classList.toggle("shown", other === button);
    // Fades out, and keeps its place until the bar has shrunk. Another grid replaces it at once.
    grid.classList.toggle("leaving", wasShown && !button);
    if (wasShown) setTimeout(() => grid.classList.remove("leaving"), 420);
    other.setAttribute("aria-expanded", String(other === button));
  }
  settings.classList.toggle("grown", Boolean(button));
}

function slide(open) {
  clearTimeout(leaving);
  settings.classList.toggle("open", open);
  sprocket.setAttribute("aria-expanded", String(open));
  if (open) return;
  kept = false;
  showGrid();
}

settings.addEventListener("pointerenter", (event) => {
  if (event.pointerType === "mouse") slide(true);
});
settings.addEventListener("pointerleave", (event) => {
  if (event.pointerType !== "mouse" || kept) return;
  leaving = setTimeout(slide, 300, false);
});
sprocket.addEventListener("click", () => {
  const close = kept;
  slide(!close);
  kept = !close;
});
for (const button of gridButtons) {
  button.addEventListener("click", () => {
    kept = true;
    showGrid(button.getAttribute("aria-expanded") === "true" ? undefined : button);
  });
}
document.addEventListener("click", ({ target }) => {
  if (!settings.contains(target)) slide(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !settings.classList.contains("open")) return;
  if (settings.contains(document.activeElement)) sprocket.focus();
  slide(false);
});

// The colour behind the page, which shows when someone pulls the page past its end.
new IntersectionObserver(
  ([entry]) => root.classList.toggle("at-footer", entry.isIntersecting),
  // Some way into the window, so that a footer just below the first screen doesn't count.
  { rootMargin: "0px 0px -10%" },
).observe(document.querySelector("footer"));

// The menu stays open beside the page, so a click elsewhere doesn't close it. Escape does.
const menu = document.querySelector("#menu");
document.addEventListener("keydown", (event) => {
  // A pop-up over the menu closes first, by itself.
  if (event.key !== "Escape" || document.querySelector(".about-app:popover-open")) return;
  if (menu.matches(":popover-open")) menu.hidePopover();
});
menu.addEventListener("toggle", ({ newState }) => {
  const focused = document.activeElement;
  if (newState === "closed" && (focused === document.body || menu.contains(focused))) {
    document.querySelector(".menu-button").focus({ preventScroll: true });
  }
});

for (const button of document.querySelectorAll(".show-password")) {
  const input = button.parentElement.querySelector("input");
  button.hidden = false;
  button.addEventListener("click", () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    button.textContent = show ? "🙉" : "🙈";
    button.setAttribute("aria-pressed", String(show));
  });
}

// The password is only needed for one of the two ways to log in.
const password = document.querySelector(".ways") && document.querySelector("#password");
if (password) {
  const update = () => {
    password.required = document.querySelector("#way-password").checked;
  };
  for (const way of document.querySelectorAll('[name="way"]'))
    way.addEventListener("change", update);
  update();
}

// Sign-up shows one step after another, as on 1.0. A step stays once it has been shown.
const confirm = document.querySelector("#confirm");
if (confirm) {
  const steps = [...document.querySelectorAll(".unfolds .step")];
  const isDone = (step) =>
    [...step.querySelectorAll("input")].every((input) => input.validity.valid);
  const update = () => {
    const differs = confirm.value !== document.querySelector("#password").value;
    confirm.setCustomValidity(differs ? confirm.dataset.differs : "");
    const [email, first, second, ...last] = steps;
    if (!email) return;
    first.hidden &&= !isDone(email);
    second.hidden &&= first.hidden || !isDone(first);
    for (const step of last) step.hidden &&= second.hidden || !isDone(second);
  };
  for (const step of steps.slice(1)) step.hidden = true;
  confirm.form.addEventListener("input", update);
  // A browser may fill in the form without an input event.
  confirm.form.addEventListener("change", update);
  confirm.form.addEventListener("keydown", (event) => {
    // The Enter key goes to the next step while there are hidden ones, which can't be sent.
    if (event.key !== "Enter" || event.target.tagName !== "INPUT") return;
    if (!steps.some((step) => step.hidden)) return;
    event.preventDefault();
    if (!event.target.reportValidity()) return;
    steps[steps.indexOf(event.target.closest(".step")) + 1]?.querySelector("input")?.focus();
  });
  update();
}

// 1.0's "kick-ass" button. The style sheet moves its stripe; this says when. Pressing it takes 0.6
// seconds, as on 1.0. Then three emojis flash for 0.7 seconds before the form is sent. People who
// prefer less motion don't wait.
const calm = matchMedia("(prefers-reduced-motion: reduce)");
for (const button of document.querySelectorAll(".next")) {
  const words = document.createElement("span");
  words.className = "words";
  words.append(...button.childNodes);
  button.append(words);

  button.addEventListener("pointerleave", () => {
    button.classList.add("returning");
    setTimeout(() => button.classList.remove("returning"), 500);
  });

  let timers = [];
  let flashing;
  const flash = () => {
    const emojis = ["🐵", "🦉", "😍"];
    flashing = document.createElement("span");
    flashing.className = "flashing";
    flashing.ariaHidden = "true";
    button.append(flashing);
    let shown = 0;
    const next = () => {
      flashing.textContent = emojis[shown++ % emojis.length];
      flashing.style.opacity = 1;
      timers.push(setTimeout(() => (flashing.style.opacity = 0), 180));
    };
    next();
    timers.push(setInterval(next, 240));
  };
  const reset = () => {
    for (const timer of timers) clearTimeout(timer);
    timers = [];
    flashing?.remove();
    button.classList.remove("shooting", "striding");
  };
  const shoot = (event, go) => {
    if (calm.matches) return;
    event.preventDefault();
    if (button.classList.contains("shooting")) return;
    button.classList.add("shooting");
    timers.push(setTimeout(() => button.classList.add("striding"), 400));
    timers.push(
      setTimeout(() => {
        flash();
        timers.push(setTimeout(go, 700));
      }, 600),
    );
  };
  // The Back button can bring this page back just as it was left.
  addEventListener("pageshow", ({ persisted }) => persisted && reset());

  const { form } = button;
  if (form) {
    form.addEventListener("submit", (event) => shoot(event, () => form.submit()));
    // It shakes when something still has to be filled in.
    form.addEventListener(
      "invalid",
      () => {
        button.classList.add("shake");
        setTimeout(() => button.classList.remove("shake"), 400);
      },
      true,
    );
  } else {
    button.addEventListener("click", (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey) return;
      shoot(event, () => location.assign(button.href));
    });
  }
}

// Shows one group of emojis at a time, with its name as a tab.
const earthlings = document.querySelector(".earthlings");
if (earthlings) {
  const groups = [...earthlings.querySelectorAll("fieldset")];
  const tabs = document.createElement("div");
  tabs.className = "tabs";
  const buttons = groups.map((group) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tab";
    button.textContent = group.querySelector("legend").textContent;
    button.addEventListener("click", () => show(group));
    return button;
  });
  const show = (shown) => {
    groups.forEach((group, i) => {
      group.hidden = group !== shown;
      buttons[i].setAttribute("aria-pressed", String(group === shown));
    });
  };
  tabs.append(...buttons);
  earthlings.prepend(tabs);
  earthlings.classList.add("tabbed");
  show(earthlings.querySelector(":checked")?.closest("fieldset") ?? groups[0]);
}

// Draws the code in six boxes. It stays one field, so pasting, autofill and screen readers work.
const code = document.querySelector("#code");
if (code) {
  const boxes = document.createElement("div");
  boxes.className = "boxes";
  boxes.ariaHidden = "true";
  for (let i = 0; i < 6; i++) boxes.append(document.createElement("span"));
  code.before(boxes);
  code.parentElement.classList.add("boxed");
  code.maxLength = 6;
  const draw = () => {
    code.setSelectionRange(code.value.length, code.value.length);
    [...boxes.children].forEach((box, i) => {
      box.textContent = code.value[i] ?? "-";
      box.classList.toggle("filled", i < code.value.length);
      box.classList.toggle("current", i === Math.min(code.value.length, 5));
    });
  };
  code.addEventListener("input", draw);
  code.addEventListener("focus", draw);
  code.addEventListener("paste", (event) => {
    // People often copy spaces along with a code.
    event.preventDefault();
    code.value = event.clipboardData.getData("text").replace(/\s/g, "").slice(0, 6);
    draw();
  });
  draw();
}

// Counts down to when a new code can be asked for, as on 1.0. Without this script, the button is
// there from the start.
const wait = document.querySelector("[data-wait]");
if (wait) {
  const button = wait.parentElement.querySelector("button");
  const clock = wait.querySelector("strong");
  const end = Date.now() + wait.dataset.wait * 1000;
  let ticking;
  const tick = () => {
    const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    clock.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    wait.hidden = left === 0;
    button.hidden = left > 0;
    if (left === 0) clearInterval(ticking);
  };
  ticking = setInterval(tick, 250);
  tick();
}

// Estimates this page's CO2 from its size, by the Sustainable Web Design Model, version 4. Everything
// happens here: 1.0's sister sites ask websitecarbon.com, which would tell it who opens which page.
const carbon = document.querySelector(".carbon");
if (carbon) {
  // Running and making data centres, networks and devices, at the world's average for electricity.
  const GRAMS_PER_BYTE = ((0.055 + 0.059 + 0.08 + 0.012 + 0.013 + 0.081) * 494) / 1e9;
  // The model's ratings: the most grams for each, and the share of web pages that are heavier.
  const RATINGS = [
    [0.04, "A+", 95],
    [0.079, "A", 90],
    [0.145, "B", 80],
    [0.209, "C", 70],
    [0.278, "D", 60],
    [0.359, "E", 50],
  ];
  const sizes = new Map();
  const format = new Intl.NumberFormat(document.documentElement.lang, {
    maximumSignificantDigits: 2,
    numberingSystem: "latn",
  });
  const show = () => {
    const grams = GRAMS_PER_BYTE * [...sizes.values()].reduce((sum, size) => sum + size, 0);
    if (!grams) return;
    const [, rating, percent] = RATINGS.find(([most]) => grams <= most) ?? [0, "F"];
    const values = [format.format(grams), rating, percent];
    carbon.querySelectorAll("[data-fill]").forEach((part, i) => {
      part.textContent = part.dataset.fill.replace("#", values[i]);
    });
    carbon.lastElementChild.hidden = !percent;
    carbon.hidden = false;
  };
  const observer = new PerformanceObserver((list) => {
    // The size without the cache, so that the second page doesn't look lighter than it is.
    for (const { name, encodedBodySize } of list.getEntries()) sizes.set(name, encodedBodySize);
    show();
  });
  for (const type of ["navigation", "resource"]) observer.observe({ type, buffered: true });
}
