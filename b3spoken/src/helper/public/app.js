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
const cardFiles = new Map();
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
  // A card shows the job and its documents. Tracking lives behind one button, and the tabs along the top
  // are where you look at everything you've applied to.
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
  for (const [id, ready] of [...cardFiles]) if (docs[id]) ready(docs[id]);
}
async function loadDue() {
  const t = await api("/api/tracker");
  docs = t.documents || {};
  $("dueCount").textContent = t.due ? `(${t.due})` : "";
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
    province: $("province").value,
    remote: $("remote").value,
    maxAgeDays: $("age").value,
    minLabel: $("minLabel").value,
    sort: $("sort").value,
    view: v,
    offset: off,
    limit,
  });

function card(j) {
  const li = el("li", "job");
  li.dataset.job = j.id;
  const top = el("div", "top");
  const scoreSlot = el("span", "slot");
  top.append(scoreSlot, el("h2", null, j.title));
  if (j.review) {
    const b = el(
      "span",
      `score ${j.match?.label.toLowerCase() || "good"}`,
      `${j.review.call} · tech ${j.review.techScore}/10 · fit ${j.review.fitScore}/10`,
    );
    b.title = `Your AI read this posting against your resume.\ntech ${j.review.techScore}/10: the languages, tools and projects it asks for.\nfit ${j.review.fitScore}/10: that plus experience, seniority, eligibility and location.\n${CALL_MEANS[j.review.call] || ""}`;
    scoreSlot.append(b);
  } else if (j.match) {
    const b = el(
      "span",
      `score ${j.match.label.toLowerCase()}`,
      `${j.match.label} · ${j.match.score}`,
    );
    b.title = `${LABEL_MEANS[j.match.label] || j.match.label}\nScored out of 100 by B3spoken from the posting and your resume (no AI).`;
    scoreSlot.append(b);
  }
  li.append(top);
  const meta = el("div", "meta");
  meta.append(el("span", null, j.company), el("span", null, j.location || ""));
  if (j.remote) meta.append(el("span", null, "Remote"));
  if (j.postedAt) meta.append(el("span", null, ago(j.postedAt)));
  else if (j.firstSeen) meta.append(el("span", null, `first seen ${ago(j.firstSeen)}`));
  // Pay reads as its own fact, not as another grey detail: it is what most people judge first.
  const pay = payText(j.match?.pay) || String(j.salary || "").trim();
  if (pay) meta.append(el("span", "pay", pay));
  // When you applied, on the tracked tabs. The tracker has recorded it all along and never showed it.
  if (j.track?.appliedAt) meta.append(el("span", "applied", `applied ${ago(j.track.appliedAt)}`));
  li.append(meta);
  if (j.aiTrap) {
    const t = el(
      "p",
      "trap",
      `AI trap in this posting: “${j.aiTrap.instruction}” B3spoken won’t follow it${j.aiTrap.phrases.length ? `, and nothing it writes will use “${j.aiTrap.phrases.join("”, “")}”` : ""}. If you write anything yourself, don’t follow it either.`,
    );
    li.append(t);
  }
  const sc = j.match?.scam;
  if (sc?.stop?.length)
    li.append(
      el(
        "p",
        "trap",
        `Possible scam: this posting ${sc.stop.join("; it ")}. Real employers don't ask for this. Don't send money or banking details.`,
      ),
    );
  else if (sc?.warn?.length)
    li.append(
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
    li.append(sum);
  } else if (j.match?.reasons?.length)
    li.append(el("p", "reasons", j.match.reasons.join(" · ")));
  // The employer's own words, always, under whatever B3spoken makes of them. Scoring is an opinion about the
  // job; this is the job. Without it there is nothing on the card the employer actually wrote.
  if (j.snippet)
    li.append(
      el("p", "snippet", j.snippet + (j.snippet.length >= 280 ? "…" : "")),
    );
  const row = el("div", "row");
  let needsChrome = null;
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
    // A supported source: Apply starts a session that fills the form in your own Chrome. The link stays an
    // ordinary link underneath, so anything the click does not handle behaves as it always did.
    if (j.canApply) {
      a.textContent = "Apply with B3spoken";
      a.title =
        "Opens this application in your Chrome and fills in what it can. You read it and submit it yourself.";
      a.addEventListener("click", (ev) => {
        if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button) return;
        ev.preventDefault();
        startApply(j, li, a);
      });
    }
    row.append(a);
    // The posting is one a form could be filled for, but there is no Chrome here: the link stays what it was.
    if (j.applyNeedsChrome && !j.canApply)
      needsChrome = el("p", "tip", "B3spoken can fill in this form for you once Google Chrome is installed on this computer. Until then, the link opens it as usual.");
  }
  if (j.source === "jobbank")
    row.append(el("span", "badge ok", "Job Bank (Government of Canada)"));
  else if (j.employerVerified !== false)
    row.append(el("span", "badge ok", "On the employer’s own site"));
  else if (j.employerUrl)
    row.append(el("span", "badge ok", "Confirmed on the employer’s site"));
  if (j.via) row.append(el("span", "badge", `via ${j.via.name || j.via}`));
  if (j.aiTrap) row.append(el("span", "badge bad", "AI trap"));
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
    } catch (e) {
      make.textContent = e.message;
    } finally {
      make.disabled = false;
    }
  });
  const prepBtn = el("button", "small", "Interview prep");
  prepBtn.type = "button";
  const prepBox = el("div", "prep");
  prepBox.hidden = true;
  prepBtn.addEventListener("click", async () => {
    if (!prepBox.hidden) {
      prepBox.hidden = true;
      return;
    }
    prepBtn.disabled = true;
    prepBtn.textContent = "Preparing…";
    try {
      drawPrep(
        prepBox,
        await api(`/api/jobs/${encodeURIComponent(j.id)}/prep`, {
          method: "POST",
        }),
      );
      prepBox.hidden = false;
    } catch (e) {
      prepBox.hidden = false;
      prepBox.replaceChildren(el("p", "problems", e.message));
    } finally {
      prepBtn.disabled = false;
      prepBtn.textContent = "Interview prep";
    }
  });
  const conBtn = el("button", "small", "Recruiter contacts");
  conBtn.type = "button";
  const conBox = el("div", "prep");
  conBox.hidden = true;
  const loadContacts = async (again = false) => {
    conBtn.disabled = true;
    conBtn.textContent = "Looking…";
    try {
      drawContacts(
        conBox,
        j,
        await api(`/api/jobs/${encodeURIComponent(j.id)}/contacts`, {
          method: "POST",
          body: JSON.stringify({ refresh: again }),
        }),
        loadContacts,
      );
      conBox.hidden = false;
    } catch (e) {
      conBox.hidden = false;
      conBox.replaceChildren(el("p", "problems", e.message));
    } finally {
      conBtn.disabled = false;
      conBtn.textContent = "Recruiter contacts";
    }
  };
  conBtn.addEventListener("click", () => {
    if (!conBox.hidden) {
      conBox.hidden = true;
      return;
    }
    loadContacts();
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
  const ready = (d) => {
    showFiles(files, j.id, { files: d, note: d.note });
    make.textContent = "Make them again";
    cardFiles.delete(j.id);
  };
  if (docs[j.id]) ready(docs[j.id]);
  else cardFiles.set(j.id, ready);
  if (j.moreLocations)
    row.append(el("span", "badge", `+${j.moreLocations} more locations`));
  li.append(row, ...(needsChrome ? [needsChrome] : []), revBox, ansBox, prepBox, conBox, helpBox, trackerControls(j));
  drawStatusBadge(li, j.track?.status);
  if (applySeen?.jobId === j.id) row.after(applyBox);
  return li;
}

// ---- Apply: the panel that shows what the session did, so you check the form here instead of hunting for it ----
// One session at a time, so one panel. It is a single element that moves into whichever card the session belongs
// to (cards are rebuilt when the list reloads). Nothing here is logged or put in a URL or a title: the text a
// session typed and the reasons it left a box are shown with textContent and go nowhere else.
const applyBox = el("section", "applypanel");
applyBox.setAttribute("aria-label", "Application");
let applySeen = null; // the last session state the helper sent
let applySig = ""; // what the panel currently shows, so a poll that changed nothing redraws nothing
let applyTimer = 0;
let applyMarked = ""; // the job the person said they submitted
let applyNotYet = ""; // the job they said they have not submitted yet
let applyOpener = null; // the Apply link that started it: focus returns there
const applyEnded = (a) => !a || ["idle", "done", "failed", "cancelled"].includes(a.state);
const APPLY_TITLE = {
  attaching: "Opening Chrome",
  documents: "Getting your resume and cover letter ready",
  navigating: "Opening the form",
  filling: "Filling in the form",
  blocked: "Waiting for you",
  review: "Read the form in Chrome, then submit it yourself",
  done: "Finished",
  failed: "Stopped",
  cancelled: "Stopped",
};
const APPLY_SOURCE = {
  drafted: "Drafted for you",
  written: "Written by you",
  stored: "Your saved answer",
  document: "Your file",
};

async function startApply(j, li, link) {
  li.querySelector(".apply-err")?.remove();
  try {
    const s = await api(`/api/jobs/${encodeURIComponent(j.id)}/apply`, {
      method: "POST",
    });
    // Only now: a refused start (another job is live) must not touch that session's panel state.
    applyOpener = link;
    applyMarked = applyNotYet = "";
    applySeen = { ...s, jobId: j.id };
    drawApply(true);
    watchApply();
  } catch (e) {
    const p = el("p", "problems apply-err", e.message);
    p.setAttribute("role", "alert");
    li.append(p);
  }
}

// Which card holds the panel, or the list itself when that job is not on this page.
function placeApply() {
  const id = applySeen?.jobId;
  const li = [...document.querySelectorAll("li.job")].find((x) => x.dataset.job === id);
  const row = li?.querySelector(".row");
  if (row) {
    if (row.nextElementSibling !== applyBox) row.after(applyBox);
  } else if (applyBox.nextElementSibling !== $("list")) $("list").before(applyBox);
}

const applyButton = (act, label, go, cls) => {
  const b = el("button", cls || "small", label);
  b.type = "button";
  b.dataset.act = act;
  let busy = false; // not `disabled`: that would drop keyboard focus out of the panel mid-click
  b.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    b.setAttribute("aria-busy", "true");
    try {
      await go();
    } catch (e) {
      applyBox.querySelector(".ap-err")?.remove();
      const p = el("p", "problems ap-err", e.message);
      p.setAttribute("role", "alert");
      applyBox.append(p);
    }
    busy = false;
    b.removeAttribute("aria-busy");
  });
  return b;
};
const applyPost = async (path, body) => {
  const s = await api(path, { method: "POST", ...(body ? { body: JSON.stringify(body) } : {}) });
  await status(); // draw what the helper now says
  return s;
};

// Reaching review is not evidence anything was submitted: only the person's own answer marks the job.
async function markApplied(jobId) {
  const li = [...document.querySelectorAll("li.job")].find((x) => x.dataset.job === jobId);
  const sel = li?.querySelector(".track select");
  if (sel) {
    // The card's own save does the one PUT (and so the follow-up date it keeps): badge, counts, leaving this tab.
    sel.value = "applied";
    sel.dispatchEvent(new Event("change"));
    // The save is async and reports its own failure nowhere; wait for the tracker to say so before releasing.
    for (let i = 0; i < 25; i++) {
      await new Promise((r) => setTimeout(r, 200));
      const t = await api("/api/tracker");
      if (t.entries?.[jobId]?.status === "applied") break;
      if (i === 24) throw new Error("The job was not marked as applied. Try again.");
    }
  } else {
    await api(`/api/tracker/${encodeURIComponent(jobId)}`, {
      method: "PUT",
      body: JSON.stringify({ status: "applied" }),
    });
    loadCounts();
    loadDue();
  }
  applyMarked = jobId;
  await applyPost("/api/apply/continue");
}

// Chrome could not be driven over its private pipe, so it was started with a debugging port instead. That port has
// no password and stays open for as long as the window does.
const portNote = () =>
  el("p", "ap-note", "Chrome was opened in a mode that keeps a local debugging connection open. Anything on this computer could use it while the window is open, so close the B3spoken Chrome window as soon as you have submitted.");

function applyList(title, cls, items, row) {
  if (!items?.length) return null;
  const box = el("div", cls);
  box.append(el("h3", "ap-h", `${title} (${items.length})`));
  const ul = el("ul", "ap-list");
  for (const it of items) ul.append(row(it));
  box.append(ul);
  return box;
}

function drawApply(focus) {
  const a = applySeen;
  const live = a && a.state !== "idle" && a.jobId;
  if (!live) {
    applyBox.remove();
    applySig = "";
    return;
  }
  const sig = JSON.stringify([a.jobId, a.state, a.step, a.reason, a.transport, a.blocked, a.filled, a.flagged, applyMarked, applyNotYet]);
  placeApply();
  if (sig === applySig) return;
  applySig = sig;
  const had = applyBox.contains(document.activeElement) ? document.activeElement.dataset?.act || "title" : "";
  const title = el("h3", "ap-title", APPLY_TITLE[a.state] || "Application");
  title.tabIndex = -1;
  title.dataset.act = "title";
  const kids = [title];
  if (a.step && !["review", "done", "failed", "cancelled", "blocked"].includes(a.state)) {
    const step = el("p", "ap-step", `${a.step[0].toUpperCase()}${a.step.slice(1)}…`);
    step.setAttribute("role", "status");
    kids.push(step);
  }
  const actions = el("div", "ap-actions");
  const stop = () => applyButton("cancel", "Cancel", () => applyPost("/api/apply/cancel"));
  if (a.state === "blocked") {
    const p = el("p", "problems", a.blocked?.prompt || "Look at the Chrome window, then press Continue.");
    p.setAttribute("role", "status");
    kids.push(p);
    if (a.transport === "port") kids.push(portNote());
    actions.append(applyButton("continue", "Continue", () => applyPost("/api/apply/continue"), "small primary"), stop());
  } else if (a.state === "review") {
    kids.push(
      el(
        "p",
        "ap-note",
        `The form is open in your Chrome window. B3spoken filled ${a.filled?.length || 0} ${a.filled?.length === 1 ? "box" : "boxes"} and left ${a.flagged?.length || 0} for you. It has not sent anything, and it can't. Check each box below against the form. B3spoken does not change a box once it is filled, so if one is wrong, correct it in the form in Chrome, then press Submit there yourself.`,
      ),
      // The attached files are listed by name only. They were written from your resume, and the only thing
      // checked on them is a project you built with someone else being claimed as yours alone.
      el("p", "ap-note", "The resume and cover letter that went on are in the list by file name only. Open them and read them too: apart from a project you built with someone else, B3spoken has not checked what they say against this form."),
      // Per-box provenance and highlighting names the AI introduced are deferred; for now the source badge and the
      // character count are what the list shows.
      el("p", "ap-note", "When you are finished with it, close the B3spoken Chrome window. The next application cannot open until you do."),
    );
    if (a.transport === "port") kids.push(portNote());
    const ask = el("p", "ap-ask", "Did you submit it?");
    kids.push(ask);
    actions.append(
      applyButton("yes", "Yes, I submitted it", () => markApplied(a.jobId), "small primary"),
      applyButton("notyet", "Not yet", async () => {
        applyNotYet = a.jobId;
        applySig = "";
        drawApply(false);
      }),
      applyButton("close", "I'm not submitting this one", () => applyPost("/api/apply/continue")),
    );
    if (applyNotYet === a.jobId)
      kids.push(el("p", "ap-note", "Nothing is marked. The form stays in Chrome. Come back and answer once you've submitted it."));
  } else if (a.state === "done") {
    kids.push(
      el("p", "ap-note", applyMarked === a.jobId ? "Marked as applied." : "Nothing was marked as applied."),
      el("p", "ap-note", "Close the B3spoken Chrome window if it is still open. The next application cannot open until you do."),
    );
    if (a.transport === "port") kids.push(portNote());
    actions.append(applyButton("close", "Close", () => applyPost("/api/apply/cancel")));
  } else if (a.state === "failed" || a.state === "cancelled") {
    const p = el("p", a.state === "failed" ? "trap" : "ap-note", a.reason || "The session stopped.");
    p.setAttribute("role", "status");
    kids.push(p);
    actions.append(applyButton("close", "Close", () => applyPost("/api/apply/cancel")));
  } else actions.append(stop());
  const filled = applyList("Filled in", "ap-filled", a.filled, (f) => {
    const li = el("li");
    const head = el("div", "ap-q");
    head.append(
      el("span", null, f.question || "Untitled box"),
      el("span", `badge ap-src ${f.source}`, APPLY_SOURCE[f.source] || "From your answers"),
    );
    li.append(head, el("div", "ap-text", f.text));
    // The box's own limit, so a long answer is seen to fit before it is submitted.
    if (f.maxlength) {
      const n = [...String(f.text)].length;
      li.append(el("div", n > f.maxlength ? "ap-why problems" : "ap-why", `${n} of ${f.maxlength} characters`));
    }
    return li;
  });
  const flagged = applyList("Left for you", "ap-flagged", a.flagged, (f) => {
    const li = el("li");
    li.append(el("div", "ap-q", f.label || "A box"), el("div", "ap-why", f.why));
    return li;
  });
  if (a.state !== "idle" && !a.filled?.length && !a.flagged?.length && ["review", "done"].includes(a.state))
    kids.push(el("p", "ap-note", "No boxes were filled and none were flagged."));
  applyBox.replaceChildren(...kids, actions, ...[filled, flagged].filter(Boolean));
  if (focus || had) (applyBox.querySelector(`[data-act="${had && had !== "title" ? had : "title"}"]`) || title).focus();
}

// The helper is polled quickly while a session is live, and left to the slow loop otherwise.
function watchApply() {
  clearTimeout(applyTimer);
  if (applySeen && !applyEnded(applySeen)) applyTimer = setTimeout(() => status().catch(() => watchApply()), 1500);
}

// Downloads a PDF through the helper (the token can't go on a plain link), then saves it with its own name.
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

const DEFAULTS = { province: "", remote: "", age: "3", minLabel: "", q: "" };
const activeFilters = () =>
  Object.entries(DEFAULTS).filter(([id, def]) => ($(id)?.value ?? def) !== def).map(([id]) => id);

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

let loadSeq = 0;
async function load(reset = true) {
  if (reset) page = 0;
  const mine = ++loadSeq;
  let r;
  try {
    r = await api(`/api/jobs?${query(view, page * PER_PAGE, PER_PAGE)}`);
  } catch (e) {
    if (mine !== loadSeq) return;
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
  cardFiles.clear();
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
          ? { label: "Clear filters", run: () => { for (const [id, def] of Object.entries(DEFAULTS)) if ($(id)) $(id).value = def; load(); } }
          : null,
      ),
    );
  }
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
  $("status").textContent = s.refreshing ? "Updating jobs…" : parts.join(" · ");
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
  noteApply(s.apply);
  return s;
}
// Redraws the panel when the session moved on. Focus follows a change of kind (a pause, the review, an end) so a
// keyboard or screen-reader user is told, but never when they are somewhere else on the page.
function noteApply(a) {
  const before = applySeen?.state;
  applySeen = a && a.state !== "idle" ? a : null;
  const away = !!document.activeElement && document.activeElement !== document.body && !applyBox.contains(document.activeElement) && document.activeElement !== applyOpener;
  const moved = !!applySeen && before !== applySeen.state && ["blocked", "review", "failed"].includes(applySeen.state);
  if (!applySeen) {
    const had = applyBox.contains(document.activeElement);
    applyBox.remove();
    applySig = "";
    if (had) (applyOpener?.isConnected ? applyOpener : $("count")).focus();
  } else drawApply(moved && !away);
  watchApply();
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
  if (!list.some((p) => /Job Bank/.test(p))) return;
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
  setTimeout(poll, 2000);
}

async function init() {
  const prof = await api("/api/profile");
  if (!prof.done) {
    location.href = "/setup";
    return;
  }
  const s = await api("/api/settings");
  $("kw").value = s.keywords.join(", ");
  $("province").value = s.province;
  $("remote").value = s.remote;
  for (const id of ["q"])
    $(id).addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => load(), 250);
    });
  for (const id of ["province", "remote", "age", "minLabel", "sort"])
    $(id).addEventListener("change", () => load());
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
      view = b.dataset.view;
      for (const x of document.querySelectorAll(".tabs button")) {
        x.classList.toggle("on", x === b);
        if (x === b) x.setAttribute("aria-current", "true");
        else x.removeAttribute("aria-current");
      }
      // Tracked tabs ignore the filters (see jobs.mjs), so the filter row is hidden there, but search and sort
      // still work and a long Applied list is unusable without them.
      // Only the board's own filters are hidden on a tracked tab; search and sort still work there.
      for (const el2 of document.querySelectorAll(".filters > *"))
        el2.hidden = !!view && !["q", "sort"].includes(el2.id || el2.querySelector?.("select,input")?.id);
      document.querySelector(".filters").hidden = false;
      if (view && !tabSorted.has(view)) { $("sort").value = "date"; tabSorted.add(view); }
      load();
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
        province: $("province").value,
        remote: $("remote").value,
      }),
    });
    await api("/api/refresh", { method: "POST" });
    poll();
  });
  poll();
}
init().catch((e) => {
  $("status").textContent = `The helper isn't answering: ${e.message}`;
});
