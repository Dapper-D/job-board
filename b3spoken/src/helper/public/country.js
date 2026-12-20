// One country's questions (where, remote work, pay, work authorization, resume line, cities), shared by setup and the job board.
// Both pages load this before their own script; each calls window.countryKit instead of keeping its own copy.
//   block(meta) -> the <section class="kit"> for one entry of /api/countries
//   fill(entry) -> fill the rendered block from a profile country entry
//   read(code)  -> the profile country entry, read back off the page
(() => {
const $ = (id) => document.getElementById(id);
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
function block(m) {
  const code = m.code, name = m.name;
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
function fill(e) {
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
const read = (code) => ({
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
window.countryKit = { block, fill, read };
})();
