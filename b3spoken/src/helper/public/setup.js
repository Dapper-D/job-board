// Onboarding: connect an AI, read the resume into the library, answer the questions, pick extra roles.
const token = document.querySelector('meta[name="b3spoken-token"]').content;
const $ = (id) => document.getElementById(id);
const api = async (path, opts = {}) => {
  const r = await fetch(path, {
    ...opts,
    headers: { "x-b3spoken-token": token, "content-type": "application/json" },
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || r.statusText);
  return body;
};
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const csv = (s) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
let settings, profile, lib;

function show(step) {
  for (const s of document.querySelectorAll(".step"))
    s.hidden = s.id !== `step-${step}`;
  for (const li of $("steps").children)
    li.classList.toggle("on", li.dataset.step === step);
  if (step === "questions") {
    startCareer(); // the AI reads the resume for role ideas while they answer
    drawApplyPanel().catch((e) => msg("contactMsg", e.message));
  }
  if (step === "roles") drawRoles();
  window.scrollTo(0, 0);
}
document.addEventListener("click", (e) => {
  const go = e.target.closest("[data-go]");
  if (go) show(go.dataset.go);
});
// The AIs B3spoken can use, and how each one is named on the resume card.
const AIS = ["codex", "claude"]; // run by B3spoken; Chrome's built-in AI runs in this page instead
const READ_BY = { rules: "B3spoken", codex: "ChatGPT", claude: "Claude", chrome: "Chrome's built-in AI" };
const canRead = (ai) => AIS.includes(ai) || ai === "chrome";
const msg = (box, text) => {
  $(box).hidden = !text;
  $(box).textContent = text || "";
};

// ---- 1. AI ----
const PLANS = {
  codex:
    "Works with any ChatGPT plan, including the free one (the free plan has a small daily limit; when it runs out, B3spoken uses its own reader until it resets). If you don\u2019t want ChatGPT to learn from your resume, open ChatGPT, go to Settings, then Data controls, and turn off \u201cImprove the model for everyone\u201d.",
  claude: "Needs a paid Claude plan (Pro or Max). Claude\u2019s free plan doesn\u2019t include Claude Code, which B3spoken uses.",
};
const SIGNIN_HELP = {
  codex:
    "A window opens and your browser asks you to sign in to ChatGPT. When the browser says you\u2019re signed in, close the window and click Check it works.",
  claude:
    'A window opens. Pick any colour theme with Enter, choose "Claude account with subscription", and sign in in your browser. When it says you\u2019re logged in, close the window and click Check it works.',
};
const aiState = {}; // provider -> message under its buttons

function aiButtons(id, info) {
  const box = el("div", "aiact");
  const btn = (text, fn, cls = "small") => {
    const b = el("button", cls, text);
    b.type = "button";
    b.addEventListener("click", (e) => {
      e.preventDefault();
      fn(b);
    });
    return b;
  };
  const msgLine = el("p", "note", aiState[id] || "");
  if (!info?.installed) {
    box.append(
      btn(
        "Install it for me",
        async (b) => {
          b.disabled = true;
          b.textContent = "Installing\u2026 (1\u20133 minutes)";
          await api("/api/ai/install", {
            method: "POST",
            body: JSON.stringify({ provider: id }),
          });
          for (;;) {
            await new Promise((r) => setTimeout(r, 2500));
            const st = (await api("/api/ai/install"))[id];
            if (st?.state === "done") {
              aiState[id] = "Installed. Next: sign in.";
              break;
            }
            if (st?.state === "failed") {
              aiState[id] =
                `The install didn\u2019t finish: ${(st.log || "").trim().split("\n").pop() || "unknown error"}`;
              break;
            }
          }
          await api("/api/ai/detect", { method: "POST" });
          drawAi();
        },
        "small primary",
      ),
    );
  } else {
    box.append(
      btn("Sign in", async () => {
        try {
          await api("/api/ai/signin", {
            method: "POST",
            body: JSON.stringify({ provider: id }),
          });
          aiState[id] = SIGNIN_HELP[id];
        } catch (e) {
          aiState[id] = e.message;
        }
        drawAi();
      }),
      btn("Check it works", async (b) => {
        b.disabled = true;
        b.textContent = "Checking\u2026";
        const r = await api("/api/ai/test", {
          method: "POST",
          body: JSON.stringify({ provider: id }),
        });
        aiState[id] = r.ok
          ? "Working and signed in."
          : r.error ||
            "It answered, but not as expected. Try signing in again.";
        if (r.ok)
          document.querySelector(`input[name="ai"][value="${id}"]`).checked =
            true;
        drawAi();
      }),
    );
  }
  box.append(msgLine);
  return box;
}

// Whether the person already has Claude Code or Codex is only known once B3spoken has looked. On a fresh
// install nothing has looked yet, so without this the step tells someone with Claude installed that they
// haven't got it. Looked for once per visit to this step; the answer is kept for the redraws after that.
let aiLooked = false;
async function drawAi() {
  if (!aiLooked) {
    aiLooked = true;
    api("/api/ai/detect", { method: "POST" }).then(drawAi).catch(() => {});
  }
  const s = await api("/api/status");
  const chrome = "LanguageModel" in self;
  const looking = !s.ai; // B3spoken hasn't looked yet, which is not the same as "you don't have it"
  const status = (info) =>
    looking
      ? "Checking whether you already have it\u2026 "
      : info?.working
        ? `Installed (${info.version}). `
        : info?.installed
          ? "Installed. "
          : "Not installed yet. ";
  const options = [
    ["codex", "ChatGPT (Codex)", `${status(s.ai?.codex)}${PLANS.codex}`, true],
    [
      "claude",
      "Claude (Claude Code)",
      `${status(s.ai?.claude)}${PLANS.claude}`,
      true,
    ],
    [
      "chrome",
      "Chrome built-in AI",
      chrome
        ? "Free and private: it runs on this computer and nothing is sent anywhere. The first time, Chrome downloads its AI (a few GB), which can take a while. It reads your resume a part at a time, so it\u2019s slower than ChatGPT or Claude."
        : "Not available in this browser. It needs desktop Chrome (version 148 or newer) on Windows 10 or 11, a Mac or Linux, with 16 GB of memory and 22 GB of free disk space. Open B3spoken in Chrome to use it.",
      chrome,
    ],
    [
      "none",
      "No AI",
      "Tailoring picks and orders your own bullets by keyword match",
      true,
    ],
  ];
  const current = document.querySelector('input[name="ai"]:checked')?.value;
  const pick =
    current ||
    (settings.ai !== "auto"
      ? settings.ai
      : s.ai?.codex?.working
        ? "codex"
        : s.ai?.claude?.working
          ? "claude"
          : "none");
  $("aiChoices").replaceChildren(
    ...options.map(([id, label, note, ok]) => {
      const l = el("label", `choice${ok ? "" : " off"}`);
      const r = el("input");
      r.type = "radio";
      r.name = "ai";
      r.value = id;
      r.checked = id === pick;
      r.disabled = !ok;
      l.append(r, el("strong", null, label), el("span", "note", note));
      if (id === "codex" || id === "claude")
        l.append(aiButtons(id, s.ai?.[id]));
      return l;
    }),
  );
}
$("aiNext").addEventListener("click", async () => {
  const ai =
    document.querySelector('input[name="ai"]:checked')?.value || "none";
  settings = await api("/api/settings", {
    method: "PUT",
    body: JSON.stringify({ ...settings, ai }),
  });
  $("tidy").hidden = !canRead(ai);
  show("resume");
});

// ---- 2. Resume ----
function drawLibrary() {
  $("libraryBox").hidden = !lib;
  $("resumeNext").disabled = !lib?.entries?.some(
    (e) =>
      !e.flagged &&
      (e.bullets?.some((b) => !b.flagged && b.text) ||
        ["education", "certifications"].includes(e.kind)),
  );
  if (!lib) return;
  const box = $("library");
  box.replaceChildren();
  if (lib.contact?.name)
    box.append(
      el(
        "p",
        "small",
        `${lib.contact.name} · read by ${READ_BY[lib.source] || "B3spoken"}`,
      ),
    );
  for (const e of lib.entries) {
    const card = el("div", "job");
    card.append(el("h2", null, e.heading || "(no heading)"));
    if (e.dates || e.kind)
      card.append(
        el("div", "meta", [e.kind, e.dates].filter(Boolean).join(" · ")),
      );
    for (const detail of e.details || [])
      card.append(el("div", "meta", detail));
    for (const b of e.bullets) {
      const row = el("div", `bullet${b.flagged ? " flagged" : ""}`);
      row.append(el("code", null, b.id), el("span", null, b.text));
      if (b.flagged) {
        row.append(el("span", "badge warn", "check"));
        const ok = el("button", "small", "Looks right");
        ok.type = "button";
        ok.addEventListener("click", async () => {
          Object.assign(
            b,
            await api(`/api/library/bullets/${encodeURIComponent(b.id)}`, {
              method: "PUT",
              body: JSON.stringify({ flagged: false }),
            }),
          );
          drawLibrary();
        });
        const fix = el("button", "small", "Fix the words");
        fix.type = "button";
        fix.addEventListener("click", async () => {
          const t = prompt("Your own words for this line:", b.text);
          if (t != null) {
            Object.assign(
              b,
              await api(`/api/library/bullets/${encodeURIComponent(b.id)}`, {
                method: "PUT",
                body: JSON.stringify({ text: t, flagged: false }),
              }),
            );
            drawLibrary();
          }
        });
        row.append(ok, fix);
      }
      card.append(row);
    }
    box.append(card);
  }
}
// Read it: B3spoken's own reader first (instant), then, with an AI picked in step 1, the AI reads it too and its
// checked version replaces the first one. Anything either reader may have missed is said in plain words.
const showWarnings = (w) => msg("resumeMsg", (w || []).join(" "));
async function readWithAi() {
  if (settings.ai === "chrome") return readWithChrome();
  $("tidy").disabled = $("upload").disabled = true;
  $("tidy").textContent = "Your AI is reading it…";
  try {
    lib = await api("/api/resume/ai", {
      method: "POST",
      body: JSON.stringify({ provider: settings.ai }),
    });
    drawLibrary();
    showWarnings(lib.warnings);
  } catch (e) {
    msg("resumeMsg", `${e.message} The version B3spoken read is kept.`);
  } finally {
    $("tidy").disabled = $("upload").disabled = false;
    $("tidy").textContent = "Read it again with my AI";
  }
}
async function upload(body) {
  msg("resumeMsg", "");
  $("upload").disabled = true;
  try {
    lib = await api("/api/resume", {
      method: "POST",
      body: JSON.stringify(body),
    });
    drawLibrary();
    showWarnings(lib.warnings);
  } catch (e) {
    msg("resumeMsg", e.message);
    return;
  } finally {
    $("upload").disabled = false;
  }
  if (canRead(settings.ai)) await readWithAi();
}

// Chrome's built-in AI is small, so B3spoken splits the resume and Chrome reads one part at a time on this
// computer. The answers go back to B3spoken, which keeps only what is word for word in the resume.
const LANG = { expectedInputs: [{ type: "text", languages: ["en"] }], expectedOutputs: [{ type: "text", languages: ["en"] }] };
async function readWithChrome() {
  const say = (t) => ($("tidy").textContent = t);
  if (!("LanguageModel" in self))
    return msg("resumeMsg", "Chrome\u2019s built-in AI isn\u2019t available in this browser, so the version B3spoken read is shown. Open B3spoken in desktop Chrome 148 or newer to use it.");
  $("tidy").disabled = $("upload").disabled = true;
  say("Chrome\u2019s AI is getting ready\u2026");
  let base;
  try {
    const avail = await LanguageModel.availability(LANG).catch(() => LanguageModel.availability());
    if (avail === "unavailable")
      throw new Error("This computer can\u2019t run Chrome\u2019s built-in AI (it needs 16 GB of memory and 22 GB of free disk space)");
    const plan = await api("/api/resume/chrome-plan");
    const opts = {
      initialPrompts: [{ role: "system", content: plan.system }],
      monitor(m) {
        m.addEventListener("downloadprogress", (e) => say(`Downloading Chrome\u2019s AI (first time only)\u2026 ${Math.round((e.loaded || 0) * 100)}%`));
      },
    };
    base = await LanguageModel.create({ ...opts, ...LANG }).catch(() => LanguageModel.create(opts));
    const answers = [];
    for (let i = 0; i < plan.prompts.length; i++) {
      say(`Chrome\u2019s AI is reading part ${i + 1} of ${plan.prompts.length}\u2026`);
      const s = await base.clone();
      try {
        answers.push(await s.prompt(plan.prompts[i], { responseConstraint: plan.schema, omitResponseConstraintInput: true }));
      } catch {
        answers.push("");
      } finally {
        s.destroy();
      }
    }
    lib = await api("/api/resume/ai", { method: "POST", body: JSON.stringify({ provider: "chrome", answers }) });
    drawLibrary();
    showWarnings(lib.warnings);
  } catch (e) {
    msg("resumeMsg", `${e.message}. The version B3spoken read is kept.`);
  } finally {
    base?.destroy();
    $("tidy").disabled = $("upload").disabled = false;
    say("Read it again with my AI");
  }
}
$("upload").addEventListener("click", () => {
  const f = $("file").files[0];
  if (!f) return msg("resumeMsg", "Choose a file first.");
  if (f.size > 10 * 1024 * 1024)
    return msg("resumeMsg", "That file is larger than 10 MB.");
  const r = new FileReader();
  r.onload = () =>
    upload({
      filename: f.name,
      dataBase64: String(r.result).split(",")[1] || "",
    });
  r.readAsDataURL(f);
});
$("usePaste").addEventListener("click", () =>
  upload({ text: $("paste").value }),
);
$("tidy").addEventListener("click", readWithAi);
$("resumeNext").addEventListener("click", () => show("questions"));

// ---- 3. Questions ----
const FIELDS = ["startDate", "missingSkills", "avoidIndustries"];
const LISTS = ["missingSkills", "avoidIndustries"];
const COUNTRY_NAME = { CA: "Canada", GB: "the United Kingdom" };
const MODE_LABEL = {
  any: "Remote, hybrid or on-site are all fine",
  remote: "Remote only",
  hybrid: "Hybrid",
  onsite: "On-site only",
};
// Each country has its own immigration categories; the words here are only the labels for the values the helper keeps.
const AUTH_LABEL = {
  CA: { citizen: "Canadian citizen", "permanent-resident": "Permanent resident", "open-work-permit": "Open work permit", "employer-permit": "Employer-specific permit", "study-permit": "Study permit", "needs-sponsorship": "Will need sponsorship" },
  GB: { citizen: "British citizen", settled: "Settled status", "pre-settled": "Pre-settled status", "skilled-worker": "Skilled Worker visa", "graduate-visa": "Graduate visa", "needs-sponsorship": "Will need sponsorship" },
};
const AUTH_HINT = { CA: "Eligible to work in Canada", GB: "Eligible to work in the UK" };
let countryMeta = [];
let picked = []; // country codes in the order they were ticked
const cid = (code, f) => $(`c-${code}-${f}`);
const field = (label, input) => {
  const l = el("label", null, label);
  l.append(input);
  return l;
};
const select = (id, options, aria) => {
  const s = el("select");
  s.id = id;
  if (aria) s.setAttribute("aria-label", aria);
  for (const [v, t] of options) {
    const o = el("option", null, t);
    o.value = v;
    s.append(o);
  }
  return s;
};
const amount = (id, unitId, placeholder, units, label) => {
  const input = el("input");
  input.id = id;
  input.type = "text";
  input.inputMode = "decimal";
  input.placeholder = placeholder;
  const pair = el("span", "pair");
  pair.append(input, select(unitId, units, "per"));
  return field(label, pair);
};
// One country's own answers: the same group the page always had (where, remote, pay, work authorization), once per country.
function countryBlock(m) {
  const code = m.code, name = COUNTRY_NAME[code] || code;
  const box = el("section", "kit");
  box.id = `c-${code}`;
  box.append(el("h2", null, `Working in ${name}`));
  const grid = el("div", "grid");
  const mode = select(`c-${code}-mode`, Object.entries(MODE_LABEL));
  const floor = amount(`c-${code}-payFloor`, `c-${code}-payFloorUnit`, code === "GB" ? "30000" : "35", [["hour", "per hour"], ["year", "per year"]], `Lowest pay you'd accept (${m.currency})`);
  const goal = amount(`c-${code}-payGoal`, `c-${code}-payGoalUnit`, code === "GB" ? "50000" : "100000", [["year", "per year"], ["hour", "per hour"]], `Pay you're aiming for (${m.currency})`);
  const auth = select(`c-${code}-workAuth`, [["", "Choose\u2026"], ...m.auth.map((v) => [v, AUTH_LABEL[code]?.[v] || v])]);
  const cities = el("input");
  cities.id = `c-${code}-cities`;
  cities.type = "text";
  cities.placeholder = code === "GB" ? "Manchester, Leeds" : "Vancouver, Burnaby, Surrey";
  const line = el("input");
  line.id = `c-${code}-workAuthLine`;
  line.type = "text";
  line.maxLength = 80;
  line.placeholder = `e.g. ${AUTH_HINT[code] || ""}`;
  const lineLabel = field("Line about this on your resume (optional)", line);
  lineLabel.append(el("span", "note", "Recruiters look for this, and leaving it out stalls applications. Write it in your own words, or leave it blank to print nothing."));
  const regions = el("fieldset", "regions");
  regions.id = `c-${code}-regions`;
  regions.append(el("legend", null, "Where for on-site or hybrid (tick none for anywhere)"));
  for (const r of m.regions) {
    const l = el("label", "mini");
    const cb = el("input");
    cb.type = "checkbox";
    cb.value = r.code;
    l.append(cb, ` ${r.name}`);
    regions.append(l);
  }
  grid.append(field("Remote work", mode), floor, goal, field("Work authorization", auth), lineLabel, field("Cities (optional)", cities));
  box.append(regions, grid);
  return box;
}
function drawCountries() {
  const box = $("countryBlocks");
  box.replaceChildren(...countryMeta.map((m) => { const b = countryBlock(m); b.hidden = true; return b; }));
  for (const cb of document.querySelectorAll("#countryPick input")) {
    cb.onchange = () => {
      picked = picked.filter((c) => c !== cb.value);
      if (cb.checked) picked.push(cb.value);
      showCountries();
    };
  }
}
function showCountries() {
  for (const cb of document.querySelectorAll("#countryPick input")) {
    cb.checked = picked.includes(cb.value);
    const b = $(`c-${cb.value}`);
    if (b) b.hidden = !cb.checked;
  }
  if (picked.length) msg("countryMsg", "");
}
function fillCountry(e) {
  const code = e.code;
  if (!$(`c-${code}`)) return;
  cid(code, "mode").value = e.mode || "any";
  for (const f of ["payFloor", "payGoal"]) {
    if (e[f] != null) cid(code, f).value = e[f];
    if (e[f] != null && e[`${f}Unit`]) cid(code, `${f}Unit`).value = e[`${f}Unit`]; // keep the page's default unit until an amount is saved
  }
  cid(code, "cities").value = (e.cities || []).join(", ");
  cid(code, "workAuth").value = e.workAuth || "";
  cid(code, "workAuthLine").value = e.workAuthLine || "";
  for (const cb of $(`c-${code}-regions`).querySelectorAll("input")) cb.checked = (e.regions || []).includes(cb.value);
}
const readCountry = (code) => ({
  code,
  mode: cid(code, "mode").value,
  regions: [...$(`c-${code}-regions`).querySelectorAll("input:checked")].map((cb) => cb.value),
  cities: csv(cid(code, "cities").value),
  payFloor: cid(code, "payFloor").value,
  payFloorUnit: cid(code, "payFloorUnit").value,
  payGoal: cid(code, "payGoal").value,
  payGoalUnit: cid(code, "payGoalUnit").value,
  workAuth: cid(code, "workAuth").value,
  workAuthLine: cid(code, "workAuthLine").value,
});
function fillQuestions() {
  $("targetRoles").value = (profile.targetRoles || []).join(", ");
  drawCountries();
  picked = (profile.countries || []).map((c) => c.code).filter((c) => $(`c-${c}`));
  for (const e of profile.countries || []) fillCountry(e);
  showCountries();
  for (const f of FIELDS) {
    const v = profile[f];
    if (v != null && v !== "") $(f).value = Array.isArray(v) ? v.join(", ") : v;
  }
}
const answers = () => {
  return {
    ...profile,
    targetRoles: csv($("targetRoles").value),
    ...Object.fromEntries(FIELDS.map((f) => [f, LISTS.includes(f) ? csv($(f).value) : $(f).value])),
    countries: picked.map(readCountry),
  };
};
let confirmedFar = new Set();
$("questionsNext").addEventListener("click", async () => {
  if (!picked.length) return msg("countryMsg", "Pick at least one country to search.");
  const a = answers();
  if (!a.targetRoles.length && lib?.roles?.length)
    a.targetRoles = lib.roles.slice(0, 2).map((r) => r.title);
  const far = [];
  for (const t of a.targetRoles) {
    const c = await api("/api/roles/check", {
      method: "POST",
      body: JSON.stringify({ target: t }),
    });
    if (c.far && !confirmedFar.has(t)) far.push(c);
  }
  if (far.length) {
    const box = $("roleWarn");
    box.hidden = false;
    box.replaceChildren();
    for (const c of far) {
      const p = el(
        "p",
        null,
        `“${c.target}” is far from what your resume shows. Closest fits: ${c.closest.join(", ") || "none found"}.`,
      );
      const keep = el("button", "small", `Keep “${c.target}”`);
      keep.type = "button";
      keep.addEventListener("click", () => {
        confirmedFar.add(c.target);
        p.remove();
        if (!box.querySelector("p")) box.hidden = true;
      });
      const use = el("button", "small", "Use the closest fits instead");
      use.type = "button";
      use.addEventListener("click", () => {
        $("targetRoles").value = [
          ...csv($("targetRoles").value).filter((x) => x !== c.target),
          ...c.closest,
        ].join(", ");
        p.remove();
        if (!box.querySelector("p")) box.hidden = true;
      });
      p.append(" ", keep, " ", use);
      box.append(p);
    }
    return;
  }
  profile = await api("/api/profile", {
    method: "PUT",
    body: JSON.stringify(a),
  });
  show("roles");
});

// ---- 4. Roles to search: the AI's career ideas (or quick rule-based roles without an AI) ----
// The AI starts reading the resume for ideas as soon as the questions are done, so they're usually ready here.
let careerAsk = null,
  picker = null;
const aiOn = () => AIS.includes(settings?.ai);
function startCareer() {
  if (aiOn() && !careerAsk)
    careerAsk = api("/api/career", { method: "POST", body: "{}" }).catch(
      (e) => ({ error: e.message }),
    );
}
async function drawRoles() {
  const box = $("roleList");
  const rule = (lib?.roles || [])
    .flatMap((r) => [
      { title: r.title, reason: r.reason || "" },
      ...(r.related || []).map((x) => ({
        title: x,
        reason: `Related to ${r.title}`,
      })),
    ])
    .slice(0, 16);
  const opts = {
    ruleRoles: rule,
    on: profile.extraRoles || [],
    fixed: profile.targetRoles || [],
  };
  let career = await api("/api/career").catch(() => null);
  if (!career?.titles && aiOn()) {
    box.replaceChildren(
      el(
        "p",
        "note",
        "Your AI is reading your resume for role ideas, including better-paid ones and some you may not have considered (about a minute)\u2026",
      ),
    );
    $("finish").disabled = true;
    startCareer();
    const r = await careerAsk;
    careerAsk = null;
    $("finish").disabled = false;
    if (r?.titles) career = r;
    else
      msg(
        "roleMsg",
        `Your AI couldn't suggest roles this time (${r?.error || "no answer"}), so these come from your resume's words. You can try again later from Edit setup.`,
      );
  }
  $("rolesLead").textContent = career?.titles
    ? "Your AI read your resume. Tick the roles you want B3spoken to search for every morning; each is off until you tick it."
    : "Roles your resume supports. Tick the ones you\u2019d take.";
  picker = rolePicker.draw(box, {
    ...opts,
    career: career?.titles ? career : null,
  });
}
$("finish").addEventListener("click", async () => {
  // Roles ticked here, plus earlier extra roles this list didn't offer (so nothing is lost).
  const shown = new Set((picker?.shown() || []).map((t) => t.toLowerCase()));
  const keep = (profile.extraRoles || []).filter(
    (t) => !shown.has(t.toLowerCase()),
  );
  await api("/api/roles", {
    method: "PUT",
    body: JSON.stringify({
      extraRoles: [...(picker?.picked() || []), ...keep],
      seen: picker?.shown() || [],
    }),
  });
  profile = await api("/api/profile", {
    method: "PUT",
    body: JSON.stringify({ ...(await api("/api/profile")), done: true }),
  });
  await api("/api/refresh", { method: "POST" });
  location.href = "/";
});

async function drawKit() {
  const { found } = await api("/api/kit/find");
  $("kitBox").hidden = false;
  if (found.length) {
    $("kitDir").value = found[0];
    $("kitMsg").textContent = `Found your kit at ${found[0]}.`;
  } else
    $("kitMsg").textContent = "Type the folder your kit is in, or skip this.";
  $("kitGo").onclick = async () => {
    $("kitGo").disabled = true;
    $("kitMsg").textContent = "Importing…";
    try {
      const r = await api("/api/kit/import", {
        method: "POST",
        body: JSON.stringify({ dir: $("kitDir").value }),
      });
      $("kitMsg").textContent =
        `Brought over ${r.imported.join(", ")}. Check each step and click Next.`;
      [settings, profile, lib] = await Promise.all([
        api("/api/settings"),
        api("/api/profile"),
        api("/api/library"),
      ]);
      if (!lib?.entries) lib = null;
      await drawAi();
      drawLibrary();
      fillQuestions();
    } catch (e) {
      $("kitMsg").textContent = e.message;
    } finally {
      $("kitGo").disabled = false;
    }
  };
}

// ---- Applying from B3spoken: contact fields, projects built with someone else, old cover letters ----
const CONTACT = ["firstName", "lastName", "email", "phone", "addressLine", "city", "province", "postalCode", "country", "linkedin", "github", "portfolio", "noticePeriod", "earliestStart", "heardAbout", "willRelocate"];
const say = (id, text) => { $(id).textContent = text || ""; };
let sharedBox = [];

// Save stays off until everything has loaded: a Save from a half-drawn panel would send blanks, and a blank
// contact field clears the answer while an empty project list clears every joint-project tick.
let panelReady = false;
const panelButtons = (on) => {
  for (const id of ["contactSave", "letterGo"]) $(id).disabled = !on;
  $("sharedSave").disabled = !on || !sharedBox.length;
};
async function drawApplyPanel() {
  panelReady = false;
  panelButtons(false);
  say("contactMsg", "Loading…");
  let loaded;
  try {
    loaded = await Promise.all([api("/api/answers"), api("/api/shared"), api("/api/bank/review")]);
  } catch (e) {
    say("contactMsg", `Could not load this section (${e.message}). Nothing was changed; reload the page to try again.`);
    return;
  }
  const [saved, sh, rv] = loaded;
  for (const k of CONTACT) $(`ac-${k}`).value = saved[k] || "";
  drawShared(sh.projects);
  $("sharedNudge").hidden = sh.reviewed || sh.unreadable || !sh.projects.length;
  $("sharedWarn").hidden = !sh.unreadable;
  $("sharedWarn").textContent = sh.unreadable ? "The file that remembers which projects you built with someone else could not be read, so none are ticked. Tick them again and save." : "";
  $("sharedNone").checked = false;
  drawReview(rv.review);
  say("contactMsg", "");
  panelReady = true;
  panelButtons(true);
}

function drawShared(projects) {
  const box = $("sharedList");
  box.textContent = "";
  sharedBox = [];
  if (!projects.length) {
    box.append(el("p", "note small", "No projects were found on your resume yet. Upload it first, then come back here."));
    return;
  }
  for (const p of projects) {
    const label = el("label", "small");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = p.shared;
    label.append(cb, document.createTextNode(` ${p.name}`));
    box.append(label);
    sharedBox.push({ name: p.name, cb });
  }
}

function drawReview(items) {
  const box = $("bankReview");
  box.textContent = "";
  if (!items.length) return;
  box.append(el("h4", null, `${items.length} answer${items.length === 1 ? "" : "s"} waiting for you`));
  for (const it of items) {
    const card = el("div", "problems");
    card.append(el("strong", null, it.question));
    if (it.employer) card.append(document.createTextNode(" "), el("span", "badge", `written for ${it.employer}`));
    if (it.flagged)
      card.append(el("p", "note small", it.employer
        ? `This still names ${it.employer}. It is only used on ${it.employer}'s own form unless you take that name out.`
        : "B3spoken could not tell which company this letter was for, so check it for company names. It is also checked again on every form."));
    const who = document.createElement("input");
    who.type = "text";
    who.value = it.employer || "";
    who.placeholder = "Company this was written for";
    who.setAttribute("aria-label", `Company for: ${it.question}`);
    const box2 = document.createElement("textarea");
    box2.rows = 5;
    box2.value = it.text;
    box2.setAttribute("aria-label", it.question);
    const ok = el("button", "small primary", "Use this answer");
    ok.type = "button";
    ok.addEventListener("click", async () => {
      ok.disabled = true;
      try {
        const r = await api("/api/bank/approve", { method: "POST", body: JSON.stringify({ key: it.key, text: box2.value, employer: who.value }) });
        say("letterMsg", "Saved. B3spoken will use it on forms that ask this question.");
        drawReview(r.review);
      } catch (e) {
        say("letterMsg", e.message);
        ok.disabled = false;
      }
    });
    card.append(el("label", "small", "Company this was written for"), who, box2, ok);
    box.append(card);
  }
}

const readAsBase64 = (file) =>
  new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).slice(String(fr.result).indexOf(",") + 1));
    fr.onerror = () => reject(new Error("Couldn't read that file."));
    fr.readAsDataURL(file);
  });

$("contactSave").addEventListener("click", async () => {
  if (!panelReady) return;
  say("contactMsg", "");
  try {
    await api("/api/answers", { method: "PUT", body: JSON.stringify(Object.fromEntries(CONTACT.map((k) => [k, $(`ac-${k}`).value]))) });
    say("contactMsg", "Saved.");
  } catch (e) {
    say("contactMsg", e.message);
  }
});
$("sharedSave").addEventListener("click", async () => {
  if (!panelReady) return;
  say("sharedMsg", "");
  const ticked = sharedBox.filter((x) => x.cb.checked).map((x) => x.name);
  const none = $("sharedNone").checked;
  if (!ticked.length && !none) return say("sharedMsg", "Tick the projects you built with someone else, or tick \u201cNone of these\u201d to say there are none.");
  if (ticked.length && none) return say("sharedMsg", "You ticked projects and also \u201cNone of these\u201d. Choose one.");
  try {
    const r = await api("/api/shared", { method: "PUT", body: JSON.stringify({ shared: ticked, none }) });
    $("sharedNudge").hidden = true;
    $("sharedNone").checked = false;
    drawShared(r.projects);
    say("sharedMsg", "Saved.");
  } catch (e) {
    say("sharedMsg", e.message);
  }
});
$("letterGo").addEventListener("click", async () => {
  if (!panelReady) return;
  const picked = [...$("letterFiles").files];
  if (!picked.length) return say("letterMsg", "Pick your cover letters first.");
  $("letterGo").disabled = true;
  say("letterMsg", "Reading…");
  try {
    const files = [];
    for (const f of picked) files.push({ filename: f.name, dataBase64: await readAsBase64(f) });
    const r = await api("/api/bank/seed", { method: "POST", body: JSON.stringify({ files }) });
    say("letterMsg", r.added
      ? `Read ${r.read} letter${r.read === 1 ? "" : "s"} and found ${r.added} answer${r.added === 1 ? "" : "s"}. Read each one below and approve the ones that sound like you.`
      : `Read ${r.read} letter${r.read === 1 ? "" : "s"}; nothing new to add.`);
    drawReview(r.review);
  } catch (e) {
    say("letterMsg", e.message);
  } finally {
    $("letterGo").disabled = !panelReady;
  }
});

(async () => {
  [settings, profile, lib, countryMeta] = await Promise.all([
    api("/api/settings"),
    api("/api/profile"),
    api("/api/library"),
    api("/api/countries"),
  ]);
  if (!lib?.entries) lib = null;
  await drawAi();
  drawLibrary();
  fillQuestions();
  if (!profile.done) drawKit().catch(() => {});
  $("tidy").hidden = !canRead(settings.ai);
  show("ai");
})().catch((e) => {
  document.querySelector("main").textContent =
    `The helper isn't answering: ${e.message}`;
});
