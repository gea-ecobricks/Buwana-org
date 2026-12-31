// Small extras for Buwana's pages. Everything needed to log in works without this file.
const root = document.documentElement;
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
themeSwitch.hidden = false;
document.querySelector(".settings-button").hidden = false;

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

// Draws the code in five boxes. It stays one field, so pasting, autofill and screen readers work.
const code = document.querySelector("#code");
if (code) {
  const boxes = document.createElement("div");
  boxes.className = "boxes";
  boxes.ariaHidden = "true";
  for (let i = 0; i < 5; i++) boxes.append(document.createElement("span"));
  code.before(boxes);
  code.parentElement.classList.add("boxed");
  code.maxLength = 5;
  const draw = () => {
    code.setSelectionRange(code.value.length, code.value.length);
    [...boxes.children].forEach((box, i) => {
      box.textContent = code.value[i] ?? "-";
      box.classList.toggle("filled", i < code.value.length);
      box.classList.toggle("next", i === Math.min(code.value.length, 4));
    });
  };
  code.addEventListener("input", draw);
  code.addEventListener("focus", draw);
  code.addEventListener("paste", (event) => {
    // People often copy spaces along with a code.
    event.preventDefault();
    code.value = event.clipboardData.getData("text").replace(/\s/g, "").slice(0, 5);
    draw();
  });
  draw();
}
