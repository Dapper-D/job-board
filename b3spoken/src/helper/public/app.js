// The board page. Talks only to the helper on this computer; every call carries this run's token.
const token = document.querySelector('meta[name="b3spoken-token"]').content;
const $ = (id) => document.getElementById(id);
const api = async (path, opts = {}) => {
  const r = await fetch(path, {
    ...opts,
    headers: {
      "x-b3spoken-token": token,
      "content-type": "application/json",
      ...(opts.headers || {}),
    },
  });
  if (!r.ok)
    throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
  return r.json();
};
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const safeLink = (u) => {
  try {
    const x = new URL(u);
    return /^https?:$/.test(x.protocol) ? x.href : null;
  } catch {
    return null;
  }
};
const ago = (iso) => {
  const t = Date.parse(iso);
  if (!t) return "";
  const d = Math.floor((Date.now() - t) / 864e5);
  return d <= 0 ? "today" : d === 1 ? "1 day ago" : `${d} days ago`;
};

// Cards on screen whose PDFs can appear when the morning's documents finish: job id -> show them.
// What the words on a card mean. Shown on hover, and spelled out under "What the labels mean".
const LABEL_MEANS = {
  Strong: "Strong: asks for what your resume already shows.",
  Good: "Good: a solid match, with a few things you'd be learning.",
  Stretch: "Stretch: worth applying to, but it asks for more than your resume shows.",
  Skip: "Skip: doesn't fit what you asked for, or you can't take it.",
};
const CALL_MEANS = {
  Apply: "Apply: your AI thinks this one is worth your time.",
  Stretch: "Stretch: a long shot your AI thinks is still worth a try.",
  Skip: "Skip: your AI advises against this one.",
};
// Pay written the way a person would say it, from the figures B3spoken already read out of the posting.
function payText(p) {
  if (!p || !p.min) return "";
  const money = (n) => "$" + Math.round(n).toLocaleString("en-CA");
  const span = p.max && p.max !== p.min ? `${money(p.min)}\u2013${money(p.max)}` : money(p.min);
  return p.unit === "hour" ? `${span} an hour` : `${span} a year`;
}
const tabSorted = new Set(); // a tracked tab defaults to newest first, once, then respects your choice
const cardFiles = new Map(); // job id -> the callbacks waiting for that job's documents
// Waits for a job's documents. The same job can be on screen twice, so each caller takes away only its own.
function watchFiles(jobId, fn) {
  if (!cardFiles.has(jobId)) cardFiles.set(jobId, new Set());
  const waiting = cardFiles.get(jobId);
  waiting.add(fn);
  return () => {
    waiting.delete(fn);
    if (!waiting.size && cardFiles.get(jobId) === waiting) cardFiles.delete(jobId);
  };
}
let prepSeen = "";
const PER_PAGE = 20; // one page of jobs; the pager under the list moves between pages
let page = 0, // which page you're on, counting from 0
  timer,
  view = "",
  docs = {};
const STATUS = [
  ["", "Not tracked"],
  ["saved", "Saved"],
  ["applied", "Applied"],
  ["interview", "Interview"],
  ["offer", "Offer"],
  ["rejected", "Rejected"],
  ["not-interested", "Not interested"],
];
const today = () => new Date().toISOString().slice(0, 10);

function trackerControls(j) {
  const box = el("div", "track");
  box.hidden = true;
  const t = j.track || {};
  const sel = el("select");
  sel.setAttribute("aria-label", "Status");
  for (const [v, label] of STATUS) {
    const o = el("option", null, label);
    o.value = v;
    o.selected = (t.status || "") === v;
    sel.append(o);
  }
  const date = el("input");
  date.type = "date";
  date.value = t.followUp || "";
  date.setAttribute("aria-label", "Follow up on");
  const notes = el("textarea");
  notes.rows = 2;
  notes.placeholder = "Notes";
  notes.value = t.notes || "";
  notes.setAttribute("aria-label", "Notes");
  const due = el("span", "badge warn", "Follow-up due");
  due.hidden = !(
    t.followUp &&
    t.followUp <= today() &&
    !["rejected", "not-interested", "offer"].includes(t.status)
  );
  const save = async () => {
    const r = await api(`/api/tracker/${encodeURIComponent(j.id)}`, {
      method: "PUT",
      body: JSON.stringify({
        status: sel.value,
        followUp: date.value,
        notes: notes.value,
      }),
    });
    j.track = r;
    date.value = r.followUp || "";
    drawStatusBadge(box.closest("li.job"), r.status);
    if (!inView(r)) {
      const li = box.closest("li.job");
      li?.classList.add("leaving");
      const next = li?.nextElementSibling;
      $("count").textContent = `Moved to ${tabName(r.status)}. ${$("count").textContent}`;
      setTimeout(() => {
        li?.unwatch?.();
        li?.remove();
        // Keep the keyboard where the person was, instead of dropping them at the top of the document.
        (next?.querySelector("a, button, select") || $("count")).focus?.();
      }, 1500);
    }
    loadCounts();
    due.hidden = !(
      r.followUp &&
      r.followUp <= today() &&
      !["rejected", "not-interested", "offer"].includes(r.status)
    );
    loadDue();
  };
  sel.addEventListener("change", save);
  date.addEventListener("change", save);
  notes.addEventListener("change", save);
  const lab = (text, c) => {
    const l = el("label", "mini");
    l.append(el("span", null, text), c);
    return l;
  };
  const more = el("details", "notes");
  more.open = !!t.notes;
  more.append(el("summary", null, "Notes"), notes);
  box.append(lab("Status", sel), lab("Follow up on", date), due, more);
  // A card shows the job and its documents. Tracking lives behind one button, and the Tracked view
  // is where you look at everything you've applied to.
  const wrap = el("div", "trackwrap");
  const open = el("button", "small track-open", t.status || t.notes ? "Tracking" : "Track this");
  open.type = "button";
  open.setAttribute("aria-expanded", "false");
  open.addEventListener("click", () => {
    box.hidden = !box.hidden;
    open.setAttribute("aria-expanded", String(!box.hidden));
  });
  if (!t.status && !t.notes) wrap.append(open);
  else box.hidden = false; // already tracked: leave it in view
  wrap.append(box);
  return wrap;
}
async function showReadyDocs() {
  const t = await api("/api/tracker");
  docs = t.documents || {};
  for (const [id, waiting] of [...cardFiles])
    if (docs[id]) for (const ready of [...waiting]) ready(docs[id]);
}
async function loadDue() {
  const t = await api("/api/tracker");
  docs = t.documents || {};
  showDue(t.due);
}
// How many follow-ups are due now, in both places that say so: the badge on the Follow-ups tab, which lives inside
// Tracked and is two clicks from anywhere else, and the rail's own Follow-Ups item, which is on every screen. A
// follow-up he does not see is a lost thread. drawRail() writes the number again on every route change.
let dueNow = 0;
function showDue(n) {
  dueNow = Number(n) || 0;
  $("dueCount").textContent = dueNow ? `(${dueNow})` : "";
  const tag = document.querySelector('#rail a[href="#followups"] .count');
  if (tag) tag.textContent = dueNow ? ` (${dueNow})` : "";
}

// Which tab a job belongs in, and the tab names.
const tabName = (s) =>
  (STATUS.find(([v]) => v === s)?.[1] || "To apply")
    .replace("Not tracked", "To apply")
    .replace("Saved", "To apply");
function inView(t = {}) {
  if (view === "tracked") return !!(t.status || t.notes);
  if (view === "due")
    return !!(
      t.followUp &&
      t.followUp <= today() &&
      !["rejected", "not-interested", "offer"].includes(t.status)
    );
  if (view) return t.status === view;
  return !t.status || t.status === "saved";
}
function drawStatusBadge(li, status) {
  if (!li) return;
  li.querySelector(".badge.stage")?.remove();
  if (status)
    li.querySelector(".top")?.append(
      el(
        "span",
        "badge stage",
        STATUS.find(([v]) => v === status)?.[1] || status,
      ),
    );
}
async function loadCounts() {
  try {
    const r = await api(`/api/jobs?${query("", 0, 1)}`);
    showCounts(r.counts, r.total); // the tab numbers only; load() owns the count line above the list
  } catch {}
}
function showCounts(c = {}, toApply = null) {
  for (const s of document.querySelectorAll(".tabs .n")) {
    const k = s.dataset.count;
    if (k) s.textContent = c[k] ? `(${c[k]})` : "";
    else if (toApply != null) s.textContent = `(${toApply})`;
  }
}
// The list query: the filters on screen, for one tab.
let aiOn = false;
const query = (v, off, limit) =>
  new URLSearchParams({
    q: $("q").value,
    country: boardCountries.join(","),
    region: JSON.stringify(regionMap()),
    remote: $("remote").value,
    maxAgeDays: $("age").value,
    minLabel: $("minLabel").value,
    sort: $("sort").value,
    view: v,
    offset: off,
    limit,
  });

// The ring on a job row. It holds one score on that score's own scale: the AI's fit out of 10, or else B3spoken's
// own out of 100. They are different judgements and neither is ever turned into the other; the arc is only how much
// of its own scale the figure fills. A job nothing has scored gets no ring at all, never an empty one.
const RING_RADIUS = 27;
function fitRing(j) {
  const fit = j.review?.fitScore,
    score = j.match?.score;
  if (!Number.isFinite(fit) && !Number.isFinite(score)) return null;
  const reviewed = Number.isFinite(fit);
  const [value, outOf] = reviewed ? [fit, 10] : [score, 100];
  const around = 2 * Math.PI * RING_RADIUS;
  const shape = (tag, attrs) => {
    const s = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, v);
    return s;
  };
  const circle = (cls, attrs) => shape("circle", { class: cls, cx: 32, cy: 32, r: RING_RADIUS, ...attrs });
  const svg = shape("svg", { viewBox: "0 0 64 64", "aria-hidden": "true" });
  // The arc's length is an SVG attribute, not a style: the page's CSP drops inline styles.
  svg.append(
    circle("fit-track", {}),
    circle("fit-arc", { "stroke-dasharray": `${(around * value) / outOf} ${around}`, transform: "rotate(-90 32 32)" }),
  );
  const figure = el("span", "fit-figure");
  if (reviewed) figure.append(el("b", null, `${value}/10`), el("small", null, "fit"));
  else figure.append(el("b", null, String(value)), el("small", null, "of 100"));
  const disc = el("span", "fit-disc");
  disc.append(svg, figure);
  const ring = el("span", "fit");
  ring.append(disc);
  return ring;
}

// The job plate: the employer's own initial, cut into a marble crest. One temple repeated down forty-five rows is
// wallpaper; this says whose row it is at a glance. The stone is drawn in CSS, so it is never a picture of anywhere:
// B3spoken has no photograph of any employer's premises and must not look as though it has. The initial is also in
// the employer line right beside it, so the plate is hidden from a screen reader rather than read out twice.
function crest(j) {
  const letter = [...String(j.company || "").trim()].find((c) => /\p{L}|\p{N}/u.test(c));
  const plate = el("span", "crest", (letter || "\u2022").toUpperCase());
  plate.setAttribute("aria-hidden", "true");
  return plate;
}

// The top of a card: what the job is, what B3spoken makes of it and the way to apply. No buttons and no panels,
// so it can stand alone as a compact row. The score column is its .slot.
function cardHead(j) {
  const head = el("div", "cardhead");
  const top = el("div", "top");
  const scoreSlot = el("span", "slot");
  // The title and the employer line share a column beside the score, so a tall ring does not push them apart.
  const heading = el("div", "heading");
  heading.append(el("h2", null, j.title));
  top.append(crest(j), scoreSlot, heading);
  const ring = fitRing(j);
  if (ring) scoreSlot.append(ring);
  const tone = (word) => `score ${word}`;
  if (j.review) {
    scoreSlot.append(
      el("span", tone(j.match?.label.toLowerCase() || "good"), j.review.call),
      el("span", "fit-tech", `tech ${j.review.techScore}/10`),
    );
    scoreSlot.title = `Your AI read this posting against your resume.\ntech ${j.review.techScore}/10: the languages, tools and projects it asks for.\nfit ${j.review.fitScore}/10: that plus experience, seniority, eligibility and location.\n${CALL_MEANS[j.review.call] || ""}`;
  } else if (j.match) {
    scoreSlot.append(el("span", tone(j.match.label.toLowerCase()), j.match.label));
    scoreSlot.title = `${LABEL_MEANS[j.match.label] || j.match.label}\nScored out of 100 by B3spoken from the posting and your resume (no AI).`;
  }
  head.append(top);
  const meta = el("div", "meta");
  meta.append(el("span", "co", j.company), el("span", "loc", j.location || ""));
  if (j.remote) meta.append(el("span", null, "Remote"));
  if (j.postedAt) meta.append(el("span", null, ago(j.postedAt)));
  else if (j.firstSeen) meta.append(el("span", null, `first seen ${ago(j.firstSeen)}`));
  // Pay reads as its own fact, not as another grey detail: it is what most people judge first.
  const pay = payText(j.match?.pay) || String(j.salary || "").trim();
  if (pay) meta.append(el("span", "pay", pay));
  // When you applied, on the tracked tabs. The tracker has recorded it all along and never showed it.
  if (j.track?.appliedAt) meta.append(el("span", "applied", `applied ${ago(j.track.appliedAt)}`));
  heading.append(meta);
  if (j.aiTrap) {
    const t = el(
      "p",
      "trap",
      `AI trap in this posting: “${j.aiTrap.instruction}” B3spoken won’t follow it${j.aiTrap.phrases.length ? `, and nothing it writes will use “${j.aiTrap.phrases.join("”, “")}”` : ""}. If you write anything yourself, don’t follow it either.`,
    );
    head.append(t);
  }
  const sc = j.match?.scam;
  if (sc?.stop?.length)
    head.append(
      el(
        "p",
        "trap",
        `Possible scam: this posting ${sc.stop.join("; it ")}. Real employers don't ask for this. Don't send money or banking details.`,
      ),
    );
  else if (sc?.warn?.length)
    head.append(
      el(
        "p",
        "problems",
        `Be careful: this posting ${sc.warn.join("; it ")}. Check the job on the employer's own careers page before you reply.`,
      ),
    );
  // The AI review comes with the card (like the Job Hunt Kit): its summary and how each requirement matches.
  if (j.review) {
    const r = j.review,
      sum = el("div", "aisum");
    if (r.summary) sum.append(el("p", null, r.summary));
    const by = (m) =>
      r.requirements.filter((q) => q.match === m).map((q) => q.requirement);
    const cut = (t) => (t.length > 60 ? `${t.slice(0, 57).trimEnd()}…` : t);
    for (const m of ["Strong", "Partial", "Gap"])
      if (by(m).length) {
        const line = el("p", "reasons");
        line.append(
          el("strong", `m-${m.toLowerCase()}`, `${m}: `),
          el(
            "span",
            null,
            by(m).slice(0, 3).map(cut).join(" · ") +
              (by(m).length > 3 ? ` (+${by(m).length - 3} more)` : ""),
          ),
        );
        sum.append(line);
      }
    if (r.leadWith.length)
      sum.append(el("p", "reasons", `Lead with: ${r.leadWith.join(", ")}`));
    head.append(sum);
  } else if (j.match?.reasons?.length)
    head.append(el("p", "reasons", j.match.reasons.join(" · ")));
  // The employer's own words, always, under whatever B3spoken makes of them. Scoring is an opinion about the
  // job; this is the job. Without it there is nothing on the card the employer actually wrote.
  if (j.snippet)
    head.append(
      el("p", "snippet", j.snippet + (j.snippet.length >= 280 ? "…" : "")),
    );
  const href = safeLink(j.applyUrl || j.url);
  if (href) {
    // Some sources give the application form; others only the posting. Say which this is.
    const form = !!safeLink(j.applyUrl);
    // Say on the control itself which of the three this is. A tooltip is not findable: before this, a form
    // B3spoken can fill and one it cannot both read "Apply" and differed only by a title attribute.
    const a = el("a", "apply", form ? "Apply on their site" : "View posting");
    a.title = form
      ? "Opens this employer's application form in your browser."
      : "Opens the job posting on the employer's site. Their Apply button is on that page.";
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    head.append(a);
  }
  return head;
}

// The interview prep and contacts panels are fetched here, so every place that shows one reports a failure the same way.
async function loadPrep(jobId, box, btn) {
  // Kept from the first call: "Look again" can start a second fetch while the button still reads as busy.
  const resting = (btn.dataset.resting ||= btn.textContent);
  btn.disabled = true;
  btn.textContent = "Preparing…";
  try {
    drawPrep(
      box,
      await api(`/api/jobs/${encodeURIComponent(jobId)}/prep`, {
        method: "POST",
      }),
    );
    box.hidden = false;
  } catch (e) {
    box.hidden = false;
    box.replaceChildren(el("p", "problems", e.message));
  } finally {
    btn.disabled = false;
    btn.textContent = resting;
  }
}

async function loadContactsFor(j, box, btn, { again = false } = {}) {
  const resting = (btn.dataset.resting ||= btn.textContent);
  btn.disabled = true;
  btn.textContent = "Looking…";
  try {
    drawContacts(
      box,
      j,
      await api(`/api/jobs/${encodeURIComponent(j.id)}/contacts`, {
        method: "POST",
        body: JSON.stringify({ refresh: again }),
      }),
      (refresh) => loadContactsFor(j, box, btn, { again: refresh }),
    );
    box.hidden = false;
  } catch (e) {
    box.hidden = false;
    box.replaceChildren(el("p", "problems", e.message));
  } finally {
    btn.disabled = false;
    btn.textContent = resting;
  }
}

// The Make button and the place its files appear. Documents already made, or finishing later, show up by
// themselves; unwatch() stops waiting for them when these controls leave the screen.
function documentControls(j) {
  const make = el("button", "small", "Make my resume and cover letter");
  make.type = "button";
  const files = el("span", "files");
  make.addEventListener("click", async () => {
    make.disabled = true;
    make.textContent = "Writing…";
    try {
      const d = await api(`/api/jobs/${encodeURIComponent(j.id)}/documents`, {
        method: "POST",
      });
      showFiles(files, j.id, d);
      make.textContent = "Make them again";
      // The answer to Make carries no caution; the tracker's list of documents does.
      loadDue().then(() => docs[j.id] && ready(docs[j.id])).catch(() => {});
    } catch (e) {
      make.textContent = e.message;
    } finally {
      make.disabled = false;
    }
  });
  let stop;
  const ready = (d) => {
    showFiles(files, j.id, { ...d, files: d });
    make.textContent = "Make them again";
    stop?.();
  };
  if (docs[j.id]) ready(docs[j.id]);
  else stop = watchFiles(j.id, ready);
  return { make, files, unwatch: () => stop?.() };
}

function card(j) {
  const li = el("li", "job");
  li.dataset.job = j.id;
  const head = cardHead(j);
  const row = el("div", "row");
  // The apply link sits first in the card's button row; the rest of the head goes straight into the card.
  const apply = head.querySelector("a.apply");
  if (apply) row.append(apply);
  li.append(...head.children);
  if (j.source === "jobbank")
    row.append(el("span", "badge ok", "Job Bank (Government of Canada)"));
  else if (j.employerVerified !== false)
    row.append(el("span", "badge ok", "On the employer’s own site"));
  else if (j.employerUrl)
    row.append(el("span", "badge ok", "Confirmed on the employer’s site"));
  if (j.via) row.append(el("span", "badge", `via ${j.via.name || j.via}`));
  if (j.aiTrap) row.append(el("span", "badge bad", "AI trap"));
  const { make, files, unwatch } = documentControls(j);
  const prepBtn = el("button", "small", "Interview prep");
  prepBtn.type = "button";
  const prepBox = el("div", "prep");
  prepBox.hidden = true;
  prepBtn.addEventListener("click", () => {
    if (!prepBox.hidden) {
      prepBox.hidden = true;
      return;
    }
    loadPrep(j.id, prepBox, prepBtn);
  });
  const conBtn = el("button", "small", "Recruiter contacts");
  conBtn.type = "button";
  const conBox = el("div", "prep");
  conBox.hidden = true;
  conBtn.addEventListener("click", () => {
    if (!conBox.hidden) {
      conBox.hidden = true;
      return;
    }
    loadContactsFor(j, conBox, conBtn);
  });
  const revBtn = el(
    "button",
    "small",
    j.review ? "Full AI review" : "Get an AI review now",
  );
  revBtn.type = "button";
  const revBox = el("div", "prep");
  revBox.hidden = true;
  const showReview = (r) => {
    j.review = r;
    drawReview(revBox, r);
    revBox.hidden = false;
    revBtn.textContent = "Full AI review";
  };
  revBtn.addEventListener("click", async () => {
    if (!revBox.hidden) {
      revBox.hidden = true;
      return;
    }
    if (j.review) return showReview(j.review);
    revBtn.disabled = true;
    revBtn.textContent = "Reviewing… (about a minute)";
    try {
      showReview(
        await api(`/api/jobs/${encodeURIComponent(j.id)}/review`, {
          method: "POST",
          body: "{}",
        }),
      );
    } catch (e) {
      revBox.hidden = false;
      revBox.replaceChildren(el("p", "problems", e.message));
      revBtn.textContent = "Get an AI review now";
    } finally {
      revBtn.disabled = false;
    }
  });
  const helpBtn = el("button", "small", "Writing help");
  helpBtn.type = "button";
  const helpBox = el("div", "prep drafts");
  helpBox.hidden = true;
  helpBtn.addEventListener("click", async () => {
    if (!helpBox.hidden) {
      helpBox.hidden = true;
      return;
    }
    helpBox.hidden = false;
    await drawDrafts(helpBox, j);
  });
  // The questions box: he pastes what this form actually asks, and every answer comes from his own material or
  // is handed back to him with a reason. The old button answered questions nobody asked and checked nothing.
  const ansBtn = el("button", "small", "Answer their questions");
  ansBtn.type = "button";
  const ansBox = el("div", "prep");
  ansBox.hidden = true;
  ansBtn.addEventListener("click", () => {
    ansBox.hidden = !ansBox.hidden;
    if (!ansBox.hidden && !ansBox.childElementCount) drawQuestionBox(ansBox, j);
  });
  row.append(make, files, revBtn, ansBtn, prepBtn, conBtn, helpBtn);
  li.unwatch = unwatch;
  if (j.moreLocations)
    row.append(el("span", "badge", `+${j.moreLocations} more locations`));
  li.append(row, revBox, ansBox, prepBox, conBox, helpBox, trackerControls(j));
  drawStatusBadge(li, j.track?.status);
  return li;
}
// Fetches a made document and hands it to the browser as a download. Nothing to do with the apply
// assistant - it is what the Resume PDF, Cover letter PDF and Download both buttons call.
async function download(jobId, kind, name) {
  const r = await fetch(
    `/api/jobs/${encodeURIComponent(jobId)}/documents/${kind}`,
    { headers: { "x-b3spoken-token": token } },
  );
  if (!r.ok) return;
  const url = URL.createObjectURL(await r.blob());
  const a = el("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function showFiles(box, jobId, d) {
  box.replaceChildren();
  // A warning about something he is about to send an employer, so it does not look like the note under it.
  if (d.caution) box.append(el("span", "trap caution", `Warning: ${d.caution}`));
  if (d.note) box.append(el("span", "problems", d.note));
  const both = el("button", "small", "Download both");
  both.type = "button";
  both.addEventListener("click", async () => {
    await download(jobId, "resume", d.files.resume);
    await download(jobId, "letter", d.files.letter);
  });
  box.append(both);
  for (const [kind, label] of [
    ["resume", "Resume PDF"],
    ["letter", "Cover letter PDF"],
  ]) {
    const b = el("button", "small link", label);
    b.type = "button";
    b.addEventListener("click", () => download(jobId, kind, d.files[kind]));
    box.append(b);
  }
}

function drawContacts(box, j, r, again) {
  box.replaceChildren();
  box.append(el("h3", null, "Who to contact"));
  if (!r.contacts.length)
    box.append(
      el(
        "p",
        "tip",
        r.domain
          ? `No hiring emails are published in the posting or on ${r.domain}.${r.hunter ? "" : " Adding a Hunter.io key (below) can find more."}`
          : "No hiring emails are published in the posting, and B3spoken doesn’t know this employer’s website.",
      ),
    );
  const ul = el("ul", "lines");
  for (const c of r.contacts) {
    const li = el("li");
    if (c.email)
      li.append(
        el("strong", null, c.email),
        el(
          "em",
          null,
          ` ${[c.name, c.position].filter(Boolean).join(", ")} (from ${c.source}${c.confidence ? `, ${c.confidence}% sure` : ""})`,
        ),
      );
    else
      li.append(
        el("strong", null, c.name),
        el(
          "em",
          null,
          ` ${c.position || ""} (named in ${c.source}; no email given, so look them up on the company's own site or write to the hiring inbox)`,
        ),
      );
    ul.append(li);
  }
  box.append(ul);
  box.append(el("h3", null, "Draft email (you review and send it)"));
  const subj = el("input");
  subj.value = r.draft.subject;
  subj.setAttribute("aria-label", "Subject");
  const body = el("textarea");
  body.rows = 9;
  body.value = r.draft.body;
  body.setAttribute("aria-label", "Email");
  box.append(subj, body);
  const row = el("div", "row");
  const copy = el("button", "small", "Copy email");
  copy.type = "button";
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(
        `Subject: ${subj.value}\n\n${body.value}`,
      );
      copy.textContent = "Copied";
    } catch {
      body.select();
    }
  });
  row.append(copy);
  const to = r.contacts.find((c) => c.email);
  if (to) {
    const a = el("a", "small link", "Open in my email app");
    const set = () => {
      a.href = `mailto:${encodeURIComponent(to.email)}?subject=${encodeURIComponent(subj.value)}&body=${encodeURIComponent(body.value)}`;
    };
    set();
    subj.addEventListener("input", set);
    body.addEventListener("input", set);
    row.append(a);
  }
  const redo = el("button", "small", "Look again");
  redo.type = "button";
  redo.addEventListener("click", () => again(true));
  row.append(redo);
  box.append(row);
  const hk = el("details");
  hk.append(
    el(
      "summary",
      null,
      r.hunter
        ? "Hunter.io key saved"
        : "Find more with your own Hunter.io key",
    ),
  );
  const key = el("input");
  key.type = "password";
  key.placeholder = "Hunter.io API key (free account at hunter.io)";
  key.setAttribute("aria-label", "Hunter.io API key");
  const save = el("button", "small", r.hunter ? "Replace key" : "Save key");
  save.type = "button";
  save.addEventListener("click", async () => {
    try {
      await api("/api/hunter-key", {
        method: "PUT",
        body: JSON.stringify({ key: key.value }),
      });
      again(true);
    } catch (e) {
      save.textContent = e.message;
    }
  });
  hk.append(key, save);
  box.append(hk);
}

// Writing help: the person's own AI drafts these from their real resume, their answers and the posting.
const TOOLS = [
  {
    kind: "linkedin",
    label: "LinkedIn note",
    inputs: [
      ["name", "text", "Their name (optional)"],
      [
        "role",
        "select",
        [
          "Recruiter",
          "Hiring manager",
          "Engineer on the team",
          "Alum of my school at the company",
        ],
      ],
    ],
  },
  {
    kind: "debrief",
    label: "Interview debrief",
    when: (s) => ["interview", "offer", "rejected"].includes(s),
    inputs: [
      [
        "notes",
        "textarea",
        "How did it go? Questions they asked, what went well, what didn’t, who you met.",
      ],
    ],
  },
  {
    kind: "negotiate",
    label: "Negotiation plan",
    when: (s) => ["interview", "offer"].includes(s),
    inputs: [
      ["offer", "text", "Offer, e.g. $95,000 base + 10% bonus"],
      ["other", "text", "Anything else (competing offer, start date)"],
    ],
  },
  {
    kind: "offer",
    label: "Offer letter review",
    when: (s) => s === "offer",
    inputs: [["text", "textarea", "Paste the offer letter text here."]],
  },
];
async function drawDrafts(box, j) {
  box.replaceChildren(el("h3", null, "Writing help (uses your AI)"));
  const saved = await api(`/api/jobs/${encodeURIComponent(j.id)}/drafts`).catch(
    () => ({}),
  );
  const status = j.track?.status || "";
  const shown = TOOLS.filter((t) => !t.when || t.when(status));
  const hidden = TOOLS.filter((t) => t.when && !t.when(status));
  if (hidden.length)
    box.append(
      el(
        "p",
        "tip",
        `More appear as you move this job along: ${hidden.map((t) => t.label).join(", ")} (set the status to Interview or Offer).`,
      ),
    );
  const bar = el("div", "toolbar"),
    area = el("div");
  box.append(bar, area);
  const open = (t) => {
    for (const b of bar.children)
      b.classList.toggle("on", b.dataset.kind === t.kind);
    area.replaceChildren();
    const values = {},
      inputs = el("div", "inputs");
    for (const [name, type, ph] of t.inputs) {
      let inp;
      if (type === "select") {
        inp = el("select");
        for (const o of ph) inp.append(el("option", null, o));
        values[name] = ph[0];
        inp.addEventListener("change", () => {
          values[name] = inp.value;
        });
        inp.setAttribute("aria-label", name);
      } else {
        inp = el(type === "textarea" ? "textarea" : "input");
        if (type !== "textarea") inp.type = "text";
        inp.placeholder = ph;
        inp.setAttribute("aria-label", ph);
        inp.addEventListener("input", () => {
          values[name] = inp.value;
        });
      }
      inputs.append(inp);
    }
    const go = el(
      "button",
      "small primary",
      saved[t.kind] ? "Write a new version" : "Write it",
    );
    go.type = "button";
    const out = el("div");
    const show = (d) => {
      out.replaceChildren(
        el("p", "tip", `${d.title} · saved ${ago(d.at)}`),
        el("p", "out", d.text),
      );
      const copy = el("button", "small", "Copy");
      copy.type = "button";
      copy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(d.text);
          copy.textContent = "Copied";
        } catch {
          copy.textContent = "Select the text and copy it";
        }
      });
      out.append(copy);
    };
    go.addEventListener("click", async () => {
      go.disabled = true;
      go.textContent = "Writing… (can take a minute)";
      try {
        const d = await api(`/api/jobs/${encodeURIComponent(j.id)}/draft`, {
          method: "POST",
          body: JSON.stringify({ kind: t.kind, values }),
        });
        saved[t.kind] = d;
        show(d);
      } catch (e) {
        out.replaceChildren(el("p", "problems", e.message));
      } finally {
        go.disabled = false;
        go.textContent = "Write a new version";
      }
    });
    inputs.append(go);
    area.append(
      inputs,
      el(
        "p",
        "tip",
        "Uses your AI plan’s allowance. Check it before you send it: it should only use what’s on your resume.",
      ),
      out,
    );
    if (saved[t.kind]) show(saved[t.kind]);
  };
  for (const t of shown) {
    const b = el("button", "small", t.label);
    b.type = "button";
    b.dataset.kind = t.kind;
    b.addEventListener("click", () => open(t));
    bar.append(b);
  }
  if (shown[0]) open(shown[0]);
}

function drawReview(box, r) {
  box.replaceChildren(
    el(
      "h3",
      null,
      `Your AI\u2019s read: ${r.call} \u00b7 technical match ${r.techScore}/10 \u00b7 overall fit ${r.fitScore}/10`,
    ),
  );
  if (r.summary) box.append(el("p", null, r.summary));
  if (r.requirements.length) {
    const ul = el("ul", "lines");
    for (const q of r.requirements) {
      const li = el("li");
      li.append(
        el("strong", null, `${q.match}: `),
        el(
          "span",
          null,
          `${q.requirement}${q.required ? "" : " (nice to have)"}`,
        ),
        el("em", null, q.evidence ? ` (${q.evidence})` : ""),
      );
      ul.append(li);
    }
    box.append(el("h3", null, "What they ask for, and what your resume shows"), ul);
  }
  if (r.gaps.length) {
    const ul = el("ul", "lines");
    r.gaps.forEach((g) => ul.append(el("li", null, g)));
    box.append(el("h3", null, "Gaps to be ready for"), ul);
  }
  if (r.leadWith.length)
    box.append(el("p", null, `Lead with: ${r.leadWith.join(", ")}`));
  if (r.eligibility)
    box.append(el("p", "tip", `Eligibility: ${r.eligibility}`));
  box.append(
    el(
      "p",
      "tip",
      `Reviewed by your AI ${ago(r.at)}. A judgement from your resume, not a promise.`,
    ),
  );
}

// The questions box. He pastes the questions this form asks; each answer comes back from his own material, or
// with a sentence saying why it is his to answer. Nothing here is sent anywhere: he copies what he wants.
function drawQuestionBox(box, j) {
  const ta = el("textarea");
  ta.rows = 5;
  ta.placeholder = "Paste the questions this application asks, one per line.";
  ta.setAttribute("aria-label", "The questions this application asks");
  const go = el("button", "small", "Answer these");
  go.type = "button";
  const out = el("div");
  box.replaceChildren(
    el("h3", null, "Their questions, answered from your resume"),
    el("p", "tip", "Paste what the form asks. Answers are drawn from your resume and your saved answers and checked against them, and anything B3spoken should not answer for you is handed back \u2014 but read each one before you paste it."),
    ta, go, out,
  );
  go.addEventListener("click", async () => {
    const text = ta.value.trim();
    if (!text) return out.replaceChildren(el("p", "tip", "Paste the questions first."));
    go.disabled = true;
    go.textContent = "Answering\u2026 (about a minute)";
    try {
      const r = await api(`/api/jobs/${encodeURIComponent(j.id)}/questions`, {
        method: "POST",
        body: JSON.stringify({ text }),
      });
      drawQuestionAnswers(out, r.answers || [], j.id);
    } catch (e) {
      out.replaceChildren(el("p", "problems", e.message));
    } finally {
      go.disabled = false;
      go.textContent = "Answer these";
    }
  });
}

function drawQuestionAnswers(out, answers, jobId) {
  if (!answers.length)
    return out.replaceChildren(el("p", "tip", "No questions found in that. Paste the questions themselves, not the whole posting."));
  out.replaceChildren(
    ...answers.map((a) => {
      const wrap = el("div", "answer");
      wrap.append(el("p", "q", a.question));
      if (a.text) {
        const body = el("p", "a", a.text);
        const copy = el("button", "small", "Copy");
        copy.type = "button";
        copy.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(a.text);
            copy.textContent = "Copied";
            setTimeout(() => (copy.textContent = "Copy"), 1500);
          } catch {
            copy.textContent = "Select it and copy";
          }
        });
        wrap.append(body, copy);
        if (a.kind === "drafted") {
          const keep = el("button", "small", "Keep this answer");
          keep.type = "button";
          keep.addEventListener("click", async () => {
            keep.disabled = true;
            try {
              await api(`/api/jobs/${encodeURIComponent(jobId)}/keep-answer`, {
                method: "POST",
                body: JSON.stringify({ question: a.question, text: a.text }),
              });
              keep.textContent = "Kept for next time";
            } catch (e) {
              keep.disabled = false;
              wrap.append(el("p", "problems", e.message));
            }
          });
          wrap.append(keep);
        }
        if (a.kind === "stored") wrap.append(el("span", "badge", "from your saved answers"));
      } else {
        wrap.append(el("p", "tip", a.why || "This one is yours to answer."));
        if (a.kind === "needs-you" && a.key) {
          const inp = el("input");
          inp.type = "text";
          inp.setAttribute("aria-label", a.question);
          const save = el("button", "small", "Save this answer");
          save.type = "button";
          save.addEventListener("click", async () => {
            const value = inp.value.trim();
            if (!value) return;
            save.disabled = true;
            try {
              await api(`/api/answers/${encodeURIComponent(a.key)}`, {
                method: "POST",
                body: JSON.stringify({ value }),
              });
              wrap.replaceChildren(el("p", "q", a.question), el("p", "a", value),
                el("span", "badge", "saved \u2014 later forms answer this themselves"));
            } catch (e) {
              save.disabled = false;
              wrap.append(el("p", "problems", e.message));
            }
          });
          wrap.append(inp, save);
        }
      }
      return wrap;
    }),
  );
}

function drawPrep(box, p) {
  box.replaceChildren();
  let group = null,
    list = null;
  for (const it of p.items) {
    if (it.group !== group) {
      group = it.group;
      box.append(el("h3", null, group));
      list = el("ol", "qs");
      box.append(list);
    }
    const li = el("li");
    li.append(el("strong", null, it.question));
    if (it.lines.length) {
      const ul = el("ul", "lines");
      for (const l of it.lines) {
        const x = el("li");
        x.append(el("span", null, l.text), el("em", null, ` (${l.from})`));
        ul.append(x);
      }
      li.append(ul);
    }
    if (it.tip) li.append(el("p", "tip", it.tip));
    list.append(li);
  }
  box.append(el("h3", null, "Questions to ask them"));
  const ul = el("ul", "lines");
  for (const q of p.ask) ul.append(el("li", null, q));
  box.append(ul);
}

// A note in place of the list: nothing matched, or the helper couldn't be reached. Either way the person is told,
// because a silently empty board looks exactly like a quiet day.
function listNote(text, action) {
  const box = el("div", "problems");
  box.append(el("span", null, text));
  if (action) {
    const b = el("button", "small", action.label);
    b.type = "button";
    b.addEventListener("click", action.run);
    box.append(document.createTextNode(" "), b);
  }
  const li = el("li");
  li.append(box);
  return li;
}

const DEFAULTS = { remote: "", age: "3", minLabel: "", q: "" };
const activeFilters = () =>
  [...Object.entries(DEFAULTS).filter(([id, def]) => ($(id)?.value ?? def) !== def).map(([id]) => id), ...(Object.keys(regionMap()).length ? ["region"] : [])];

// Which page numbers the pager shows: the first and last always, the current one with a neighbour either
// side, and a 0 where numbers were left out (drawn as an ellipsis, never as a page).
// <pager-window>
function pageWindow(current, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const keep = new Set([1, pages, current - 1, current, current + 1]);
  if (current <= 4) for (const n of [2, 3, 4, 5]) keep.add(n);
  if (current > pages - 4) for (const n of [pages - 4, pages - 3, pages - 2, pages - 1]) keep.add(n);
  const out = [];
  for (let n = 1; n <= pages; n++) {
    if (keep.has(n)) out.push(n);
    else if (out[out.length - 1] !== 0) out.push(0);
  }
  return out;
}
// </pager-window>

function drawPager(total) {
  const box = $("pager");
  box.replaceChildren();
  const pages = Math.ceil(total / PER_PAGE);
  box.hidden = pages <= 1;
  if (pages <= 1) return;
  // Moving pages puts you at the top of the list, and tells a screen reader where you are, instead of
  // leaving you halfway down a page of jobs you have already read.
  const go = async (to) => {
    page = to;
    await load(false);
    $("count").scrollIntoView({ block: "start" });
    $("count").focus();
  };
  const step = (label, to, enabled) => {
    const b = el("button", "page-step", label);
    b.type = "button";
    b.disabled = !enabled;
    if (enabled) b.addEventListener("click", () => go(to));
    box.append(b);
  };
  step("Previous", page - 1, page > 0);
  for (const n of pageWindow(page + 1, pages)) {
    if (!n) {
      const gap = el("span", "page-gap", "\u2026");
      gap.setAttribute("aria-hidden", "true");
      box.append(gap);
      continue;
    }
    const here = n === page + 1;
    const b = el("button", here ? "page on" : "page", n.toLocaleString());
    b.type = "button";
    b.setAttribute("aria-label", `Page ${n} of ${pages}`);
    if (here) {
      b.setAttribute("aria-current", "page");
      b.disabled = true;
    } else b.addEventListener("click", () => go(n - 1));
    box.append(b);
  }
  step("Next", page + 1, page + 1 < pages);
}

// Cards about to leave #list stop waiting for their documents. A card elsewhere (a pasted link) keeps waiting.
function dropCards() {
  for (const li of $("list").children) li.unwatch?.();
}

// A compact row is the card's header without the long reading. The trap and scam warnings stay.
function compactRow(j) {
  const li = el("li", "job dash-row");
  li.append(cardHead(j));
  for (const extra of li.querySelectorAll(".aisum, .reasons, .snippet")) extra.remove();
  drawStatusBadge(li, j.track?.status);
  return li;
}

// The dashboard: four figures and the four best matches, from /api/jobs for the To apply view. The two come from
// different sets of jobs: `total` is narrowed by the Job Matches filters, `counts` is the whole pool, and each
// tile says which. Avg Fit Score is the AI's fit out of 10 and nothing else (never B3spoken's own score out of
// 100), averaged over the reviewed jobs in this one response, and left out when there are none.
function drawDashboard(r) {
  // `glyph` is the name of the tile's icon; the stylesheet draws it from the class, so moving a tile does not
  // move its icon. The three spans stay the tile's only children: the browser check reads them by position.
  const figure = (label, value, note, glyph) => {
    const li = el("li", `figure fig-${glyph}`);
    // Value first: a tile is a number with a name under it, not a name with a number under it. The browser
    // check reads the three by class, so this order is the design's to choose.
    li.append(el("span", "figure-value", value), el("span", "figure-label", label), el("span", "figure-note", note));
    return li;
  };
  const figures = el("ul", "figures");
  figures.append(
    figure("Matched Jobs", r.total.toLocaleString(), "with your Job Matches filters", "matched"),
    figure("Applications", r.counts.applied.toLocaleString(), "in Applied \u00b7 all countries", "applied"),
    figure("Follow-Ups", r.counts.due.toLocaleString(), "due now \u00b7 all countries", "due"),
  );
  const fits = r.jobs.map((j) => j.review?.fitScore).filter(Number.isFinite);
  if (fits.length)
    figures.append(
      figure(
        "Avg Fit Score",
        (fits.reduce((a, b) => a + b, 0) / fits.length).toFixed(1),
        `out of 10 \u00b7 ${fits.length} AI-reviewed of the top ${r.jobs.length}`,
        "fit",
      ),
    );
  const bar = el("div", "dash-bar");
  const all = el("a", "view-all", "View All");
  all.href = "#matches";
  bar.append(el("h2", null, "Top matches"), all);
  const rows = el("ol", "list");
  for (const j of r.jobs.slice(0, 4)) rows.append(compactRow(j));
  $("dashBody").replaceChildren(
    figures,
    bar,
    rows.childElementCount ? rows : el("p", "dash-empty", "No matches to show. Job Matches has your search and filters."),
  );
}

// The dashboard asks for its own jobs, always the first page and best match first, so it does not depend on
// which list, page or sort order the person was last on. `asked` is a request already sent for exactly that.
let dashSeq = 0;
async function loadDashboard(asked) {
  const mine = ++dashSeq;
  const q = query("", 0, PER_PAGE);
  q.set("sort", "score");
  try {
    const r = await (asked || api(`/api/jobs?${q}`));
    if (mine === dashSeq) drawDashboard(r);
  } catch (e) {
    if (mine !== dashSeq) return;
    const box = el("div", "problems", `Couldn't load your dashboard (${e.message}). `);
    const again = el("button", "small", "Try again");
    again.type = "button";
    again.addEventListener("click", () => loadDashboard());
    box.append(again);
    $("dashBody").replaceChildren(box);
  }
}

let loadSeq = 0;
async function load(reset = true) {
  if (reset) page = 0;
  const mine = ++loadSeq;
  const asked = api(`/api/jobs?${query(view, page * PER_PAGE, PER_PAGE)}`);
  // New jobs or a changed country show on the dashboard too. When the list is asking for the same thing
  // (To apply, first page, best match first) the dashboard reads this answer instead of asking again.
  if (route === "#dashboard") loadDashboard(view === "" && page === 0 && $("sort").value === "score" ? asked : null);
  let r;
  try {
    r = await asked;
  } catch (e) {
    if (mine !== loadSeq) return;
    dropCards();
    $("list").replaceChildren(
      listNote(`Couldn't load your jobs (${e.message}).`, { label: "Try again", run: () => load(reset) }),
    );
    $("count").textContent = "";
    $("pager").hidden = true;
    return;
  }
  if (mine !== loadSeq) return; // a newer load started while this one was in flight
  // The page you were on can empty out while you sit on it: jobs expire overnight, or a refresh drops some.
  const pages = Math.ceil(r.total / PER_PAGE);
  if (r.total && page >= pages) {
    page = pages - 1;
    return load(false);
  }
  dropCards();
  $("list").replaceChildren(...r.jobs.map((j) => card(j)));
  if (cardFiles.size) showReadyDocs().catch(() => {}); // documents made since the page last looked
  const first = page * PER_PAGE + 1;
  const last = page * PER_PAGE + r.jobs.length;
  $("count").textContent =
    r.jobs.length < r.total
      ? `Jobs ${first.toLocaleString()}\u2013${last.toLocaleString()} of ${r.total.toLocaleString()}`
      : `${r.total.toLocaleString()} ${r.total === 1 ? "job" : "jobs"}`;
  if (view) loadCounts();
  else showCounts(r.counts, r.total);
  drawPager(r.total);
  if (!r.total) {
    const on = activeFilters();
    $("list").replaceChildren(
      listNote(
        on.length
          ? "No jobs match those filters."
          : view
            ? "Nothing in this tab yet."
            : "No new jobs today. B3spoken looks again every morning.",
        on.length
          ? { label: "Clear filters", run: () => { for (const [id, def] of Object.entries(DEFAULTS)) if ($(id)) $(id).value = def; regionPick = {}; drawRegions(); load(); } }
          : null,
      ),
    );
  }
}

// What stands in for the board while a refresh runs: the turning hourglass, and under it placeholder cards for
// the jobs on their way. It lives in #skel, beside the list and apart from the filter row, so neither load() nor
// the filters touch it.
//
// `want` is the whole of the state. null is "no refresh is running" and takes the block away — the one flag the
// helper clears in a finally, so a refresh that fails ends the wait too. "" is "a refresh is running and no
// country is named yet", which used to show nothing at all: that first stretch of every refresh was an empty
// page under the words "Updating jobs…", and it is the state the owner photographed. A country code is that
// country's jobs arriving, which names the cards.
//
// The cards stand in for the board's own list, so they are drawn only where that list is what is being refilled:
// not on a tracked tab, where the list is the tracker and a refresh replaces nothing in it, and not on the
// dashboard, which has rows of its own. The hourglass is shown in both places all the same, because the refresh
// is running wherever he happens to be standing.
let skelShown = null,
  skelWant = null;
function drawSkeletons(want) {
  skelWant = want;
  const on = want !== null;
  const cards = on && !view && BOARD_ROUTES.has(currentRoute());
  const named = on && want ? nameOf(want) : "";
  const key = on ? `${cards}|${named}` : null;
  if (key === skelShown) return;
  skelShown = key;
  const box = $("skel");
  box.hidden = !on;
  // The block's label is the one thing a screen reader takes from it, and only a named country earns one: the
  // status line already says "Updating jobs…" into its own live region, and a label here saying the same would
  // be read out twice.
  if (named) box.setAttribute("aria-label", `Getting jobs for ${named}`);
  else box.removeAttribute("aria-label");
  $("skelCards").replaceChildren(
    ...(cards
      ? [0, 1, 2].map(() => {
          const c = el("li", "skel");
          c.append(el("span", "skel-bar skel-title"), el("span", "skel-bar"), el("span", "skel-bar skel-short"));
          return c;
        })
      : []),
  );
}

async function status() {
  const s = await api("/api/status");
  const parts = [];
  if (s.pool)
    parts.push(
      `Job pool: ${s.pool.count.toLocaleString()} jobs, ${ago(s.pool.generatedAt)}`,
    );
  if (s.jobBank) parts.push(`Job Bank: ${s.jobBank.count.toLocaleString()}`);
  const chosen = s.settings?.ai;
  const ai =
    chosen === "none"
      ? { label: "none (rule-based)" }
      : chosen === "chrome"
        ? { label: "Chrome built-in AI" }
        : s.ai && (s.ai[chosen] || Object.values(s.ai).find((a) => a.working));
  parts.push(ai ? `AI: ${ai.label}` : "AI: none found yet");
  aiOn = ["codex", "claude"].includes(s.settings?.ai);
  if (
    s.preparing?.running &&
    s.preparing.reviews &&
    s.preparing.reviews.done < s.preparing.reviews.total
  )
    parts.push(
      `AI reviewing new jobs ${s.preparing.reviews.done}/${s.preparing.reviews.total}`,
    );
  else if (s.preparing?.running)
    parts.push(`Making documents ${s.preparing.done}/${s.preparing.total}`);
  else if (s.preparing?.ready)
    parts.push(`Resume and cover letter ready for ${s.preparing.ready} jobs`);
  // As the morning's documents are made, the cards on screen get their download buttons without a reload.
  const prepNow = s.preparing ? `${s.preparing.running}|${s.preparing.done}|${s.preparing.ai}` : "";
  if (prepNow !== prepSeen && cardFiles.size) {
    prepSeen = prepNow;
    showReadyDocs().catch(() => {});
  }
  // The hourglass turns and the placeholder cards pulse for the whole of a refresh, named once a country is
  // named. All of it follows the one flag that clears "Updating jobs…", which the helper clears in a finally,
  // so a failed refresh ends the wait too.
  const arriving = s.refreshing ? s.fetching || "" : null;
  drawSkeletons(arriving);
  $("status").textContent = arriving
    ? `Getting jobs for ${nameOf(arriving)}…`
    : s.refreshing
      ? "Updating jobs…"
      : parts.join(" · ");
  if (s.newIdeas && !s.refreshing) {
    const b = el(
      "button",
      "link ideas-note",
      `${s.newIdeas} new role idea${s.newIdeas === 1 ? "" : "s"} from your resume`,
    );
    b.type = "button";
    b.addEventListener("click", openRoles);
    $("status").append(" · ", b);
  }
  if (s.version) $("version").textContent = s.version;
  if (s.update?.available) {
    $("update").hidden = false;
    $("updateText").textContent =
      `B3spoken ${s.update.version} is available (you have ${s.version}). Your setup, tracker and documents are kept.`;
  }
  showProblems(s.problems);
  return s;
}

// Problems from the last refresh. A Job Bank problem gets a button that checks Job Bank from this computer.
let shownProblems = "";
function showProblems(list) {
  const key = list.join(" ");
  if (key === shownProblems) return; // don't redraw (and lose a check result) every few seconds
  shownProblems = key;
  const box = $("problems");
  box.hidden = !list.length;
  box.replaceChildren(el("span", null, key));
  if (!list.some((p) => /Job Bank/.test(p)) || !boardCountries.includes("CA")) return; // Job Bank is Canada's
  const btn = el("button", "small", "Check Job Bank now");
  btn.type = "button";
  const out = el("div");
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    btn.textContent = "Checking… (about 10 seconds)";
    try {
      const r = await api("/api/jobbank/check", { method: "POST" });
      const ul = el("ul", "lines");
      for (const l of r.lines)
        ul.append(el("li", null, `${l.ok ? "PASS" : "FAIL"}: ${l.text}`));
      out.replaceChildren(
        ul,
        el(
          "p",
          null,
          r.advice + (r.refreshing ? " Getting Job Bank jobs now…" : ""),
        ),
      );
      if (r.refreshing) poll();
    } catch (e) {
      out.replaceChildren(el("p", null, e.message));
    } finally {
      btn.disabled = false;
      btn.textContent = "Check Job Bank again";
    }
  });
  box.append(" ", btn, out);
}

// Health check: what works, what needs attention, and what to do about it.
async function health() {
  const box = $("health");
  if (!box.hidden && box.dataset.done) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  box.dataset.done = "";
  box.replaceChildren(el("p", null, "Checking…"));
  try {
    const r = await api("/api/health");
    const ul = el("ul");
    for (const i of r.items) {
      const li = el("li");
      li.append(
        el("span", `st ${i.status}`, i.status),
        el("span", null, `${i.name}: ${i.text}`),
      );
      if (i.fix && i.status !== "PASS") li.append(el("span", "fix", i.fix));
      ul.append(li);
    }
    const close = el("button", "small", "Close");
    close.type = "button";
    close.addEventListener("click", () => {
      box.hidden = true;
    });
    const auto = el("label", "mini");
    const cb = el("input");
    cb.type = "checkbox";
    const s = await api("/api/settings");
    cb.checked = s.autostart !== false;
    cb.addEventListener("change", async () => {
      try {
        await api("/api/autostart", {
          method: "PUT",
          body: JSON.stringify({ on: cb.checked }),
        });
        health();
        health();
      } catch (e) {
        cb.checked = !cb.checked;
        alert(e.message);
      }
    });
    auto.append(
      cb,
      el(
        "span",
        null,
        " Start B3spoken when I sign in to this computer (it runs in the background, so new jobs and documents are ready each morning)",
      ),
    );
    const per = el("label", "mini");
    const n = el("input");
    n.type = "number";
    n.min = "0";
    n.max = "200";
    n.value = String(s.reviewsPerDay ?? 30);
    n.style.width = "5em";
    n.addEventListener("change", async () => {
      try {
        await api("/api/settings", {
          method: "PUT",
          body: JSON.stringify({ reviewsPerDay: Number(n.value) }),
        });
      } catch (e) {
        alert(e.message);
      }
    });
    per.append(
      el(
        "span",
        null,
        "New jobs your AI reviews each day, best first (each job once; 0 turns it off): ",
      ),
      n,
    );
    const pop = el("label", "mini");
    const pcb = el("input");
    pcb.type = "checkbox";
    pcb.checked = s.notifyNew !== false;
    pcb.addEventListener("change", async () => {
      try {
        await api("/api/settings", {
          method: "PUT",
          body: JSON.stringify({ notifyNew: pcb.checked }),
        });
      } catch (e) {
        pcb.checked = !pcb.checked;
        alert(e.message);
      }
    });
    pop.append(
      pcb,
      el(
        "span",
        null,
        " Show a Windows pop-up when new matches arrive (B3spoken checks for new jobs every few hours while it runs)",
      ),
    );
    box.replaceChildren(
      el(
        "h3",
        null,
        r.worst === "PASS"
          ? "Everything works"
          : r.worst === "WARN"
            ? "Working, with things to look at"
            : "Something needs fixing",
      ),
      ul,
      auto,
      pop,
      per,
      close,
    );
    box.dataset.done = "1";
  } catch (e) {
    box.replaceChildren(
      el("p", "problems", `The health check didn't run: ${e.message}`),
    );
  }
}

// New role ideas (the AI re-checks the resume each week): a note in the status line opens a pop-up with switches.
// Saving updates the searches straight away, so there's no need to go back through setup.
let rolesOpen = false;
async function openRoles() {
  const box = $("rolesBox");
  if (rolesOpen) return;
  rolesOpen = true;
  try {
    const [c, prof] = await Promise.all([
      api("/api/career"),
      api("/api/profile"),
    ]);
    if (!c?.titles) {
      rolesOpen = false;
      return;
    }
    const searching = new Set((c.searching || []).map((x) => x.toLowerCase())),
      asked = c.answered || {};
    const fresh = [...c.titles, ...c.unexpected, ...c.higherPay]
      .map((t) => t.title)
      .filter(
        (t) => !searching.has(t.toLowerCase()) && !asked[t.toLowerCase()],
      );
    const pick = rolePicker.draw($("rolesPick"), {
      career: c,
      on: prof.extraRoles || [],
      fixed: prof.targetRoles || [],
      only: fresh,
    });
    $("rolesSave").onclick = async () => {
      $("rolesSave").disabled = true;
      try {
        await api("/api/roles", {
          method: "PUT",
          body: JSON.stringify({
            extraRoles: pick.picked(),
            seen: pick.shown(),
          }),
        });
        box.close();
        await status();
        load();
      } catch (e) {
        alert(e.message);
      } finally {
        $("rolesSave").disabled = false;
      }
    };
    $("rolesLater").onclick = () => box.close();
    box.onclose = () => {
      rolesOpen = false;
    };
    box.showModal();
  } catch {
    rolesOpen = false;
  }
}

async function update() {
  $("updateGo").disabled = true;
  $("updateGo").textContent = "Downloading and checking…";
  try {
    const r = await api("/api/update/install", { method: "POST" });
    $("updateText").textContent = r.manual
      ? "Downloaded and checked. Open the release page to install it on this computer."
      : `Installing ${r.version}. B3spoken will close and open again by itself in about a minute; then refresh this page.`;
    $("updateGo").hidden = true;
  } catch (e) {
    $("updateText").textContent = e.message;
    $("updateGo").disabled = false;
    $("updateGo").textContent = "Try again";
  }
}

// Keeps the status line (and document progress) current.
setInterval(() => status().catch(() => {}), 5000);

// While the morning's jobs come in, the board shows yesterday's (when there are any), then today's once they're ready.
let shownWhileRefreshing = false;
async function poll() {
  const s = await status().catch(() => null);
  if (s && !s.refreshing) {
    shownWhileRefreshing = false;
    await load(false).catch(() => {}); // a failed load must not stop the loop; load(false) keeps your page
    return;
  }
  if (s?.scores && !shownWhileRefreshing) {
    shownWhileRefreshing = true;
    await load(false).catch(() => {});
  }
  // No list is loaded while a first fetch has nothing scored, so the dashboard would stay blank: draw it once.
  if (route === "#dashboard" && !$("dashBody").childElementCount) loadDashboard();
  setTimeout(poll, 2000);
}

// The documents, prep and contacts pages: a second way into what a card does, for someone who knows what they want
// to do before they know which job. Tracked jobs come first, then the best of the rest that have been scored.
const PICK_ORDER = ["interview", "offer", "applied", "saved", "", "rejected", "not-interested"];
async function drawPicker(box, onPick) {
  const mine = (box.seq = (box.seq || 0) + 1);
  let tracked, others;
  try {
    const rest = query("", 0, 200); // the most one request gives; the best are picked out below
    // What is typed or narrowed on Job Matches is for that list, not for this one.
    rest.set("q", "");
    rest.set("minLabel", "");
    rest.set("sort", "score");
    const [a, b] = await Promise.all([
      api(`/api/jobs?${new URLSearchParams({ view: "tracked", sort: "score", limit: 200 })}`),
      api(`/api/jobs?${rest}`),
    ]);
    // Best first in the server's order, within each status and within the rest. The server ranks a job an AI has
    // read by fit x 10 (tailor/review.mjs), which is one ordering laid across two scales; the dashboard, Job
    // Matches and Tracked all show that order, so this page shows it too. One "best match" everywhere beats a
    // purer one here and a different one two clicks away. Whether the server should rank that way is the owner's
    // question, open and put to him; it is not answered in this file. The sort is stable, so only the status
    // groups below move anything.
    const rank = (j) => PICK_ORDER.indexOf(j.track?.status || "");
    tracked = a.jobs.sort((x, y) => rank(x) - rank(y));
    const have = new Set(tracked.map((j) => j.id));
    // A job nothing has scored is not a match to offer.
    // Likewise as served: see the note above. No sort of its own, so this list cannot disagree with Job Matches.
    others = b.jobs
      .filter((j) => !have.has(j.id) && (Number.isFinite(j.match?.score) || Number.isFinite(j.review?.fitScore)))
      .slice(0, PER_PAGE);
  } catch (e) {
    if (mine !== box.seq) return;
    const note = el("div", "problems", `Couldn't load your jobs (${e.message}). `);
    const again = el("button", "small", "Try again");
    again.type = "button";
    again.addEventListener("click", () => drawPicker(box, onPick));
    note.append(again);
    box.replaceChildren(note);
    return;
  }
  if (mine !== box.seq) return;
  if (!tracked.length && !others.length) {
    const note = el(
      "p",
      "pick-empty",
      "Nothing to pick yet: no job is tracked and none has been scored. Press Track this on a job and give it a status, in ",
    );
    const link = el("a", "view-all", "Job Matches");
    link.href = "#matches";
    note.append(link, ".");
    box.replaceChildren(note);
    return;
  }
  const scroll = el("div", "pick-scroll");
  for (const [title, jobs] of [["Your tracked jobs", tracked], ["Best matches", others]]) {
    if (!jobs.length) continue;
    const list = el("ul");
    for (const j of jobs) {
      const b = el("button");
      b.type = "button";
      b.dataset.id = j.id;
      b.setAttribute("aria-pressed", String(box.dataset.chosen === j.id));
      const status = STATUS.find(([v]) => v && v === j.track?.status)?.[1];
      b.append(el("strong", null, j.title), el("span", null, [j.company, status || j.location].filter(Boolean).join(" · ")));
      b.addEventListener("click", () => {
        box.dataset.chosen = j.id;
        for (const x of box.querySelectorAll("button")) x.setAttribute("aria-pressed", String(x === b));
        onPick(j);
      });
      const li = el("li");
      li.append(b);
      list.append(li);
    }
    scroll.append(el("h2", null, title), list);
  }
  box.replaceChildren(scroll);
}

// What each of those pages puts under the job that was picked.
const PICK_PAGES = {
  "#docs": (li, j) => {
    const { make, files, unwatch } = documentControls(j);
    li.unwatch = unwatch;
    const row = el("div", "row");
    row.append(make, files);
    const help = el("div", "prep drafts");
    li.append(row, help);
    drawDrafts(help, j);
    showReadyDocs().catch(() => {}); // documents made since the board last asked
  },
  "#prep": (li, j) => fetchedPanel(li, "Interview prep", (box, btn) => loadPrep(j.id, box, btn)),
  "#contacts": (li, j) => fetchedPanel(li, "Recruiter contacts", (box, btn) => loadContactsFor(j, box, btn)),
};
// Picking the job is the ask, so the panel is fetched at once; the button asks again.
function fetchedPanel(li, label, load) {
  const btn = el("button", "small", label);
  btn.type = "button";
  const box = el("div", "prep");
  box.hidden = true;
  btn.addEventListener("click", () => load(box, btn));
  li.append(btn, box);
  load(box, btn);
}
function drawPickPage(hash) {
  const view = $(hash.slice(1)),
    picked = view.querySelector(".picked");
  drawPicker(view.querySelector(".picker"), (j) => {
    picked.querySelector("li.job")?.unwatch?.();
    const li = compactRow(j);
    const list = el("ul", "list");
    list.append(li);
    picked.replaceChildren(list);
    PICK_PAGES[hash](li, j);
  });
}

// The views, in the order and groups the navigation lists them: the job flow, documents and preparation, settings.
const ROUTES = [
  { hash: "#dashboard", label: "Dashboard", group: 1 },
  { hash: "#matches", label: "Job Matches", group: 1 },
  { hash: "#tracked", label: "Tracked", group: 1 },
  { hash: "#followups", label: "Follow-Ups", group: 1 },
  { hash: "#docs", label: "Resume & Cover Letter", group: 2 },
  { hash: "#prep", label: "Interview Prep", group: 2 },
  { hash: "#contacts", label: "Contacts", group: 2 },
  { hash: "#settings", label: "Settings", group: 3 },
];
// The views that show the job list, with its search, filters, paste box and pager.
const BOARD_ROUTES = new Set(["#matches", "#tracked", "#followups"]);
let route = "#dashboard";
const currentRoute = () => route;

// The dashboard's greeting. The heading greets him by the first name he typed into setup, which the helper
// already holds; with nothing stored it greets him without one. It is never a placeholder and never a guess —
// the owner is the only person this build belongs to, and someone else's name, or "[Name]", would be worse
// than no name at all. Asked for once per load, after the rail is drawn, so a slow answer never holds the board.
let greeted = false;
async function drawGreeting() {
  if (greeted) return;
  greeted = true;
  let first = "";
  try {
    first = String((await api("/api/answers"))?.firstName || "").trim();
  } catch {
    first = "";
  }
  if (first) $("dashboardTitle").textContent = `Welcome back, ${first}!`;
}

// The rail: a link for each view, in its group, with the current one marked. The links are made once and only
// re-marked after that. They are plain in-page links, so after one is used the next Tab goes into the view it opened.
function drawRail() {
  const rail = $("rail");
  if (!rail.childElementCount) {
    // The sigil at the head of the rail, as in the mockup: the wreath and the temple are drawn by the
    // stylesheet, so nothing is fetched. The header already names the app to a screen reader, so this is
    // hidden from one rather than read out a second time.
    const mark = el("div", "mark");
    mark.setAttribute("aria-hidden", "true");
    mark.append(el("span", "sigil"), el("b", null, "B3spoken"));
    rail.append(mark);
    for (const group of new Set(ROUTES.map((r) => r.group))) {
      const list = el("ul");
      for (const r of ROUTES.filter((x) => x.group === group)) {
        const a = el("a", null, r.label);
        a.href = r.hash;
        // Follow-Ups carries the number due, the way the tab strip used to carry it on every screen.
        if (r.hash === "#followups") a.append(el("span", "count"));
        const item = el("li");
        item.append(a);
        list.append(item);
      }
      rail.append(list);
    }
  }
  const tag = rail.querySelector('a[href="#followups"] .count');
  if (tag) tag.textContent = dueNow ? ` (${dueNow})` : "";
  for (const a of rail.querySelectorAll("a")) {
    if (a.hash !== currentRoute()) {
      a.removeAttribute("aria-current");
      continue;
    }
    a.setAttribute("aria-current", "page");
    // On a narrow window the rail scrolls sideways: bring the current item into it, without moving the page.
    // Rounded up: scrollLeft is kept in whole pixels, so a shortfall of a fraction of one would leave the item
    // sitting a hair over the edge, which at 400px is the item that was just opened looking clipped.
    const box = rail.getBoundingClientRect(), at = a.getBoundingClientRect();
    if (at.left < box.left) rail.scrollLeft -= Math.ceil(box.left - at.left);
    else if (at.right > box.right) rail.scrollLeft += Math.ceil(at.right - box.right);
  }
}

// Which view is on screen and which rail item is marked: the part of show() that fetches nothing. init() runs it
// before its first await, so a start that fails partway still leaves every section one click away.
function applyRoute(hash) {
  route = ROUTES.some((r) => r.hash === hash) ? hash : "#dashboard";
  drawRail();
  for (const v of document.querySelectorAll(".view")) v.hidden = `#${v.id}` !== route;
  // A class, not `hidden`: #skel and #pager use `hidden` to say whether they have anything to show.
  const main = document.querySelector("main");
  main.classList.toggle("no-board", !BOARD_ROUTES.has(route));
  // The dashboard is the page the app opens on, so it keeps the waiting block even though it has no list.
  main.classList.toggle("on-dashboard", route === "#dashboard");
  // Which route he is on decides whether the placeholder cards belong under the hourglass; the hourglass itself
  // is shown wherever the block is. Nothing is redrawn unless that answer changed.
  drawSkeletons(skelWant);
}

// Shows one view and hides the rest; anything unrecognised is the dashboard, never a blank page. The list is only
// loaded again when the view it has to show changes, so moving around keeps your page of results.
function show(hash) {
  applyRoute(hash);
  const onBoard = BOARD_ROUTES.has(route);
  if (PICK_PAGES[route]) drawPickPage(route);
  if (!onBoard) return;
  // Tracked keeps the tab last picked on it; its tabs are the only thing that changes which one that is.
  // No tab marked is To apply: this runs from a hashchange, where a throw would leave the person on no view at all.
  const want =
    route === "#tracked"
      ? document.querySelector(".tabs button.on")?.dataset.view ?? ""
      : route === "#followups" ? "due" : "";
  if (want !== view) showList(want);
}

// Puts one tracked view in the list: "" is To apply, "due" is Follow-ups, the rest are statuses.
function showList(wanted) {
  view = wanted;
  drawSkeletons(skelWant);
  // Tracked tabs ignore the filters (see jobs.mjs), so the filter row is hidden there, but search and sort
  // still work and a long Applied list is unusable without them.
  // Only the board's own filters are hidden on a tracked tab; search and sort still work there.
  for (const el2 of document.querySelectorAll(".filters > *"))
    el2.hidden = !!view && !["q", "sort"].includes(el2.id || el2.querySelector?.("select,input")?.id);
  document.querySelector(".filters").hidden = false;
  if (view && !tabSorted.has(view)) { $("sort").value = "date"; tabSorted.add(view); }
  load();
}

// The countries the person picked in setup, and what the board knows about each (its regions, with names).
let boardCountries = [],
  countryMeta = [];
let remoteTouched = false;
const nameOf = (code) => countryMeta.find((c) => c.code === code)?.name || code;
const MODE_TO_REMOTE = { any: "yes", remote: "only", onsite: "no" };
// Regions only mean something inside their own country, so each searched country gets its own dropdown, in the
// chips' order, and the board shows the union: Ontario in Canada and anywhere in the UK is both lists together.
let regionPick = {}; // country code -> the region chosen in it ("" is anywhere)
// The regions in force: only the searched countries, only the ones actually narrowed.
const regionMap = () => Object.fromEntries(boardCountries.filter((c) => regionPick[c]).map((c) => [c, regionPick[c]]));
function drawRegions() {
  const box = $("regions");
  box.replaceChildren();
  for (const code of boardCountries) {
    const m = countryMeta.find((c) => c.code === code);
    if (!m?.regions?.length) continue;
    const sel = el("select");
    sel.id = `region-${code}`;
    sel.setAttribute("aria-label", `Region in ${m.name.replace(/^the /, "")}`);
    sel.append(new Option(`Anywhere in ${m.name}`, ""));
    for (const r of m.regions) sel.append(new Option(r.name, r.code));
    sel.value = m.regions.some((r) => r.code === regionPick[code]) ? regionPick[code] : "";
    regionPick[code] = sel.value;
    sel.addEventListener("change", () => {
      regionPick[code] = sel.value;
      load();
    });
    box.append(sel);
  }
}
// The saved view's regions, one per country. A view saved before the board had a dropdown per country carries one
// country and one region; that region belongs to that country alone, never to another.
function savedRegions(settings) {
  if (settings.regions && Object.keys(settings.regions).length) return { ...settings.regions };
  return settings.country && settings.region ? { [settings.country]: settings.region } : {};
}
// The board's own copy of the profile's two country lists: the ones searched, and the ones switched off with their answers kept.
let setAside = [];
function drawCountries(prof) {
  boardCountries = (prof.countries || []).map((c) => c.code);
  setAside = prof.setAside || [];
  const box = $("countries");
  box.replaceChildren();
  const only = boardCountries.length < 2;
  for (const code of boardCountries) {
    const chip = el("span", "chip");
    const x = el("button", "chipx", "×");
    x.type = "button";
    const name = nameOf(code).replace(/^the /, "");
    x.setAttribute("aria-label", only ? `Remove ${name} (your only country)` : `Remove ${name}`);
    if (only) {
      x.disabled = true;
      x.title = "Your only country. Add another before removing this one.";
    }
    x.addEventListener("click", () => removeCountry(code));
    chip.append(el("span", null, name), x);
    box.append(chip);
  }
  const rest = countryMeta.filter((m) => !boardCountries.includes(m.code));
  if (rest.length) {
    const pick = el("select", "chipadd");
    pick.id = "countryPickAdd";
    pick.setAttribute("aria-label", "Add a country");
    pick.append(new Option("Add a country", ""));
    for (const m of rest) pick.append(new Option(m.name.replace(/^the /, ""), m.code));
    pick.addEventListener("change", () => {
      const code = pick.value;
      pick.value = "";
      if (code) addCountry(code);
    });
    box.append(pick);
  }
}
// The whole profile goes back, never a piece of it: setup keeps fields the board does not show.
async function putCountries(mutate) {
  const prof = await api("/api/profile");
  mutate(prof);
  // Saving a finished profile resets the Job Bank keywords to the roles. A chip click is not a change of roles,
  // so the keywords the person has set go back exactly as they were.
  const { keywords } = await api("/api/settings");
  const saved = await api("/api/profile", { method: "PUT", body: JSON.stringify(prof) });
  await api("/api/settings", { method: "PUT", body: JSON.stringify({ keywords }) });
  drawCountries(saved);
  drawRegions();
  // The profile is saved from here on. A refresh that fails is a different problem and is reported as one.
  try {
    await api("/api/refresh", { method: "POST" });
  } catch {
    return false;
  }
  poll();
  return true;
}
// A chip's message has a line of its own under the chips. The status line and the problems box are redrawn by the
// poll every few seconds, so a message written there is gone before it is read; this one stays until the next chip action.
const countryNote = (text) => {
  const n = $("countryNote");
  n.textContent = text || "";
  n.hidden = !text;
};
const REFRESH_FAILED = "Saved, but the job list couldn't refresh. Press Refresh to try again.";
const closeCountryBlock = () => $("countryAdd").replaceChildren();
async function addCountry(code) {
  closeCountryBlock();
  countryNote("");
  const kept = setAside.find((c) => c.code === code);
  if (kept) {
    // Answers already stored for this country: switching it back on does not ask them again.
    // The answers restored are the ones in the fresh profile, not the board's cached copy.
    try {
      const ok = await putCountries((p) => {
        const fresh = (p.setAside || []).find((c) => c.code === code);
        if (!fresh) throw new Error("its saved answers are gone; reload the page and add it again");
        p.setAside = p.setAside.filter((c) => c.code !== code);
        p.countries = [...(p.countries || []).filter((c) => c.code !== code), fresh];
      });
      if (!ok) countryNote(REFRESH_FAILED);
    } catch (e) {
      countryNote(`Couldn't add the country: ${e.message}`);
    }
    return;
  }
  const meta = countryMeta.find((m) => m.code === code);
  if (!meta) return;
  const box = $("countryAdd");
  const block = window.countryKit.block(meta);
  const msg = el("p", "countryMsg");
  msg.setAttribute("role", "status");
  const save = el("button", "primary", `Add ${meta.name.replace(/^the /, "")}`);
  save.type = "button";
  const cancel = el("button", null, "Cancel");
  cancel.type = "button";
  cancel.addEventListener("click", closeCountryBlock);
  save.addEventListener("click", async () => {
    save.disabled = true;
    msg.textContent = "";
    try {
      const entry = window.countryKit.read(code);
      const ok = await putCountries((p) => {
        p.countries = [...(p.countries || []).filter((c) => c.code !== code), entry];
        p.setAside = (p.setAside || []).filter((c) => c.code !== code);
      });
      closeCountryBlock();
      if (!ok) countryNote(REFRESH_FAILED);
    } catch (e) {
      msg.textContent = `Couldn't save: ${e.message}`;
      save.disabled = false;
    }
  });
  const row = el("div", "countryActions");
  row.append(save, cancel);
  box.append(block, msg, row);
  block.scrollIntoView?.({ block: "nearest" });
}
async function removeCountry(code) {
  countryNote("");
  try {
    const ok = await putCountries((p) => {
      const gone = (p.countries || []).find((c) => c.code === code);
      if (!gone || p.countries.length < 2) throw new Error("Your only country can't be removed");
      p.countries = p.countries.filter((c) => c.code !== code);
      p.setAside = [...(p.setAside || []).filter((c) => c.code !== code), gone];
    });
    if (!ok) countryNote(REFRESH_FAILED);
  } catch (e) {
    countryNote(`Couldn't remove the country: ${e.message}`);
  }
}
// What "remote" starts as before the person has saved a view of their own. It is only the board's view of the
// list, taken from the setup answers each time until they save; it is never written back as a profile answer.
function viewRemote(prof) {
  const r = new Set((prof.countries || []).map((c) => MODE_TO_REMOTE[c.mode] || "yes"));
  return r.size === 1 ? [...r][0] : "yes";
}

async function init() {
  // Before the first fetch, because any of them can fail and the rail is what is left to click when one does.
  // The hash listener goes up with it: without it a rail link changes the hash and nothing moves. A failed start
  // is the state in which he most needs the setup page, so it is the one state he must not be stranded in.
  // Moving to the dashboard draws it. On opening, the first load() from poll() does.
  drawRail();
  applyRoute(location.hash);
  drawGreeting();
  window.addEventListener("hashchange", () => {
    show(location.hash);
    if (route === "#dashboard") loadDashboard();
  });
  const prof = await api("/api/profile");
  if (!prof.done) {
    location.href = "/setup";
    return;
  }
  const s = await api("/api/settings");
  $("kw").value = s.keywords.join(", ");
  countryMeta = await api("/api/countries");
  drawCountries(prof);
  regionPick = savedRegions(s);
  drawRegions();
  $("remote").value = s.viewSaved ? s.remote : viewRemote(prof);
  for (const id of ["q"])
    $(id).addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => load(), 250);
    });
  $("remote").addEventListener("change", () => (remoteTouched = true));
  for (const id of ["remote", "age", "minLabel", "sort"])
    $(id).addEventListener("change", () => {
      load();
    });
  $("updateGo").addEventListener("click", update);
  $("healthGo").addEventListener("click", health);
  $("checkUpdate").addEventListener("click", async () => {
    const b = $("checkUpdate");
    b.disabled = true;
    b.textContent = "Checking…";
    try {
      const u = await api("/api/update?force=1");
      if (u?.available) {
        await status();
        b.textContent = `Version ${u.version} is ready`;
      } else
        b.textContent = u?.error
          ? "Couldn’t check (try later)"
          : "You have the newest version";
    } catch {
      b.textContent = "Couldn’t check (try later)";
    } finally {
      setTimeout(() => {
        b.disabled = false;
        b.textContent = "Check for updates";
      }, 6000);
    }
  });
  for (const b of document.querySelectorAll(".tabs button"))
    b.addEventListener("click", () => {
      for (const x of document.querySelectorAll(".tabs button")) {
        x.classList.toggle("on", x === b);
        if (x === b) x.setAttribute("aria-current", "true");
        else x.removeAttribute("aria-current");
      }
      showList(b.dataset.view);
    });
  $("pasteGo").addEventListener("click", async () => {
    const url = $("pasteUrl").value.trim();
    if (!url) return;
    $("pasteGo").disabled = true;
    $("pasteGo").textContent = "Checking…";
    $("pasteMsg").hidden = true;
    try {
      const r = await api("/api/paste", {
        method: "POST",
        body: JSON.stringify({ url }),
      });
      $("pasted").prepend(card(r.job));
      $("pasteUrl").value = "";
    } catch (e) {
      $("pasteMsg").hidden = false;
      $("pasteMsg").textContent = e.message;
    } finally {
      $("pasteGo").disabled = false;
      $("pasteGo").textContent = "Check link";
    }
  });
  await loadDue();
  $("refresh").addEventListener("click", async () => {
    await api("/api/refresh", { method: "POST" });
    poll();
  });
  $("saveKw").addEventListener("click", async () => {
    const cur = await api("/api/settings");
    await api("/api/settings", {
      method: "PUT",
      body: JSON.stringify({
        ...cur,
        keywords: $("kw").value.split(","),
        // Only what the person chose is saved: the regions they narrowed, each under its own country. The old
        // single country and region are cleared, since the map now says it all. The remote default taken from
        // the profile is saved as a view only once they have changed that select themselves.
        country: "",
        region: "",
        regions: regionMap(),
        remote: remoteTouched ? $("remote").value : cur.remote,
        viewSaved: cur.viewSaved === true || remoteTouched,
      }),
    });
    await api("/api/refresh", { method: "POST" });
    poll();
  });
  show(location.hash);
  poll();
}
init().catch((e) => {
  $("status").textContent = `The helper isn't answering: ${e.message}`;
});
