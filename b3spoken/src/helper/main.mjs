#!/usr/bin/env node
// B3spoken helper: start it, and the board opens in the browser at http://127.0.0.1:<port>/.
//   node src/helper/main.mjs [--port 4748] [--no-open] [--offline]
// Private build: port 4748 and its own data folder, so it runs beside the public B3spoken (4747).
// On start it checks for a newer job pool (and verifies it), loads Job Bank for the last 14 days,
// and looks for ChatGPT (Codex) or Claude (Claude Code) on this computer.
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { dataDir, ensureDir, readJson, writeJson } from "./paths.mjs";
import { updatePool, loadPool } from "./pool.mjs";
import { refreshJobBank, mergeJobs, PROVINCES } from "./jobs.mjs";
import {
  detect,
  startInstall,
  installStatus,
  openSignIn,
  testAi,
  AI_PROVIDERS,
} from "./ai.mjs";
import { createServer } from "./server.mjs";
import { createSession } from "./apply/session.mjs";
import { drivable } from "./apply/adapters/index.mjs";
import { answerFor } from "./apply/draft.mjs";
import { answerBlock } from "./apply/block.mjs";
import { startChrome, findChrome } from "./apply/chrome.mjs";
import { writeAnswer, clearAnswer, readAnswers } from "./apply/answers.mjs";
import { seedFromLetters, lettersFromFiles, reviewList, approveAnswer } from "./apply/seed.mjs";
import { markShared, projectList, withShared, sharedStatus } from "./apply/shared.mjs";
import { soleClaim, writeEntry, normalise as normaliseQuestion } from "./apply/bank.mjs";
import { extractText } from "./resume/extract.mjs";
import { unsupported } from "./tailor/pdf.mjs";
import {
  buildLibrary,
  parseAiJson,
  requireResumeContent,
} from "./resume/library.mjs";
import { readResume, rulesWarnings } from "./resume/aireader.mjs";
import { chromePlan } from "./resume/chromeread.mjs";
import { suggestRoles, checkTarget } from "./roles.mjs";
import { cleanProfile, searchRoles, yearly } from "./profile.mjs";
import { ask } from "./ai.mjs";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  renameSync,
} from "node:fs";
import { makeContext, scoreJob, yearsOfExperience } from "./tailor/match.mjs";
import { checkLink } from "./paste.mjs";
import { VERSION } from "./version.mjs";
import { findContacts, draftEmail } from "./contacts.mjs";
import { noteCounts, entriesMissingEmployer } from "./resume/quality.mjs";
import { addressFor, employerCities } from "./places.mjs";
import {
  findKits,
  readKit,
  libraryText,
  hintedKit,
  KIT_HINT,
} from "./importkit.mjs";
import {
  checkForUpdate,
  downloadUpdate,
  runInstaller,
  installSource,
  restartFromSource,
} from "./updater.mjs";
import { insideExe } from "./assets.mjs";
import { newMatches, popupText } from "./newjobs.mjs";
import { fileURLToPath } from "node:url";
import { queryJobs as queryList, MAX_AGE_DAYS, PREP_MIN_SCORE } from "./jobs.mjs";
import { buildPrep, PREP_PROMPT, cleanQuestions } from "./tailor/prep.mjs";
import { cleanEntry, dueToday } from "./tracker.mjs";
import { CAREER_PROMPT, cleanCareer, withMarket } from "./tailor/career.mjs";
import { fromReview } from "./tailor/review.mjs";
import { findAiTrap, usesTrap, trapNote } from "./tailor/guard.mjs";
import { checkJobBank } from "./jobbankcheck.mjs";
import { REVIEW_PROMPT, cleanReview } from "./tailor/review.mjs";
import {
  setAutostart,
  autostartOn,
  relaunchHidden,
  startTray,
  showNotice,
} from "./desktop.mjs";
import {
  DRAFTS,
  cleanDraftInput,
  draftPrompt,
  cleanDraft,
} from "./tailor/drafts.mjs";

// Added to every AI prompt for a posting with an AI trap, so the AI never falls for it. The trap's own words are
// fenced and stripped of quote marks: quoting them inline let a crafted posting close the quote and carry on as
// though it were B3spoken speaking.
// A job with its AI trap (if any) attached, for the board.
const TRAPS = new WeakMap(); // a job's AI trap is found once, not again each time scores change
const withTrap = (j) => {
  if (!TRAPS.has(j)) TRAPS.set(j, findAiTrap(j.description) || null);
  const t = TRAPS.get(j);
  return t ? { ...j, aiTrap: t } : j;
};
import {
  planResume,
  renderResumeWithReport,
  coverLetter,
  renderCoverLetter,
  fileSafe,
  PICK_PROMPT,
  TAILOR_PROMPT,
  checkTailored,
} from "./tailor/tailor.mjs";

const AI_CHOICES = ["auto", "codex", "claude", "chrome", "none"];
export const DEFAULT_SETTINGS = {
  keywords: [],
  province: "",
  remote: "yes",
  ai: "auto",
  autostart: true,
  notifyNew: true,
  reviewsPerDay: 30,
};

export function cleanSettings(s = {}) {
  const keywords = (Array.isArray(s.keywords) ? s.keywords : [])
    .map((k) =>
      String(k)
        .replace(/[\u0000-\u001f]/g, "")
        .trim()
        .slice(0, 60),
    )
    .filter(Boolean)
    .slice(0, 100);
  return {
    keywords: [...new Set(keywords)],
    province: PROVINCES.includes(s.province) ? s.province : "",
    remote: ["yes", "no", "only"].includes(s.remote) ? s.remote : "yes",
    ai: AI_CHOICES.includes(s.ai) ? s.ai : "auto",
    autostart: s.autostart !== false, // start in the background when the person signs in to their computer
    notifyNew: s.notifyNew !== false, // a pop-up on this computer when a refresh brings new matches
    // New jobs the AI reviews on its own each day (like the Job Hunt Kit's 30 per refresh): each job once, best first.
    reviewsPerDay:
      Number.isFinite(Number(s.reviewsPerDay)) &&
      s.reviewsPerDay !== "" &&
      s.reviewsPerDay != null
        ? Math.max(0, Math.min(200, Math.round(Number(s.reviewsPerDay))))
        : 30,
  };
}

export function createApp(
  dir,
  { offline = false, log = console.log, deps = {} } = {},
) {
  ensureDir(dir);
  const settingsFile = join(dir, "settings.json");
  let settings = cleanSettings({
    ...DEFAULT_SETTINGS,
    ...readJson(settingsFile, {}),
  });
  let pool = null,
    jobBank = null,
    merged = [],
    byId = new Map(),
    ai = null;
  const state = { refreshing: false, lastRefresh: null, problems: [] };
  const pastedFile = join(dir, "pasted.json");
  // Jobs you've tracked are kept on this computer, so they stay in their tab after they leave the daily pool.
  const keptFile = join(dir, "tracked-jobs.json");
  const remerge = () => {
    const live = [...(pool?.pool.jobs || []), ...readJson(pastedFile, [])],
      liveIds = new Set(live.map((j) => j.id));
    merged = mergeJobs(
      [...live, ...readJson(keptFile, []).filter((j) => !liveIds.has(j.id))],
      jobBank?.jobs,
    );
    byId = new Map(merged.map((j) => [j.id, j]));
    cityIndex = null; // rebuilt from the new pool the next time a document needs it
  };
  // Private build: where each employer is, read off its own postings. Only built when a document asks for it.
  let cityIndex = null;
  const employerCityIndex = () => (cityIndex ||= employerCities(merged));

  async function refresh({ force = false } = {}) {
    if (state.refreshing)
      return { started: false, reason: "already refreshing" };
    state.refreshing = true;
    state.problems = [];
    try {
      if (!offline) {
        try {
          await (deps.updatePool || updatePool)(dir, { log });
        } catch (e) {
          state.problems.push(
            `Couldn't get today's job pool (${e.message}); showing the last good copy.`,
          );
        }
      }
      pool = loadPool(dir);
      if (!pool)
        state.problems.push(
          "No job pool on this computer yet. Check the internet connection and refresh.",
        );
      if (!offline && !process.env.B3SPOKEN_SKIP_JOBBANK) {
        state.jobBankTry = Date.now();
        try {
          jobBank = await refreshJobBank(dir, settings, {
            force,
            log,
            fetchJobs: deps.jobBank,
            now: state.jobBankTry,
          });
        } catch (e) {
          jobBank = readJson(join(dir, "jobbank.json"), null);
          state.problems.push(jobBankProblem(e, jobBank));
        }
        if (jobBank?.missed?.length && jobBank.fetchedAt === state.jobBankTry)
          state.problems.push(
            `Job Bank answered some searches but not ${jobBank.missed.length === 1 ? `"${jobBank.missed[0].keyword}"` : `${jobBank.missed.length} of them`}; B3spoken will ask again in about an hour.`,
          );
      } else jobBank = readJson(join(dir, "jobbank.json"), null);
      remerge();
      await scoreAhead(); // score everything now, in batches, so the board opens fast and keeps answering
      ai = await (deps.detect || detect)();
      state.lastRefresh = new Date().toISOString();
    } finally {
      state.refreshing = false;
    }
    try {
      announceNew();
    } catch (e) {
      log(`new-match pop-up skipped: ${e.message}`);
    }
    prepareAll().catch((e) => log(`preparing documents stopped: ${e.message}`));
    return { started: true };
  }

  // Makes the resume and cover letter ahead of time for every job on the board (every match from the last 14 days,
  // scoring PREP_MIN_SCORE or more, best first, up to PREP_LIMIT), so each card has its PDFs ready to download in the morning.
  // Quick rule-based versions first for all of them (a fraction of a second each), then, with an AI connected,
  // the AI picks the order for the best ones. When the resume or answers change, they're made again.
  let preparing = null,
    prepAgain = false,
    prepStamp = "";
  const PREP_LIMIT = 200;
  const AI_PREP_LIMIT = 12;
  const documentStamp = () =>
    createHash("sha256")
      .update(
        "resume-layout-v3|job-city-address-v2|" +
          JSON.stringify(ob.library()) +
          "|" +
          JSON.stringify(ob.profile()),
      )
      .digest("hex");
  // The jobs on the board that get documents: matches from the last 14 days at Stretch or better.
  function boardMatches(limit = PREP_LIMIT) {
    const t = tracker();
    return queryList(
      reviewedJobs().map((j) => (t[j.id] ? { ...j, track: t[j.id] } : j)),
      {
        province: settings.province,
        remote: settings.remote,
        maxAgeDays: MAX_AGE_DAYS,
        minLabel: "Stretch",
        minScore: PREP_MIN_SCORE,
        limit,
      },
    ).jobs;
  }

  // After a refresh: a pop-up when matches arrived that weren't on the board before (see newjobs.mjs).
  // Needs a finished setup; the first check only remembers what's there.
  const noticeFile = join(dir, "notified.json");
  function announceNew() {
    if (!pool || !ob.profile().done) return null;
    const { fresh, state: seen } = newMatches(
      boardMatches(),
      readJson(noticeFile, null),
    );
    writeJson(noticeFile, seen);
    // Only a running B3spoken (started by start(), or a test that passes its own notify) shows pop-ups.
    if (!fresh.length || !settings.notifyNew || (!deps.notify && !desktop.mode))
      return null;
    const note = { ...popupText(fresh), url: desktop.url || "" };
    (deps.notify || showNotice)(dir, note);
    log(`${note.title}`);
    return note;
  }

  async function prepareAll() {
    if (offline && !deps.allowOfflinePrep) return;
    if (applyLive()) return; // the person's application has the machine; status() starts this again afterwards
    if (preparing?.running) {
      prepAgain = true; // new jobs or a new resume while it runs: go round once more when it's done
      return;
    }
    const lib = ob.library(),
      prof = ob.profile();
    if (!lib?.entries || !prof.done) return;
    const libStamp = documentStamp();
    prepStamp = libStamp;
    const t = tracker();
    const board = () =>
      reviewedJobs().map((j) => (t[j.id] ? { ...j, track: t[j.id] } : j));
    const list = boardMatches();
    const index = readJson(join(dir, "documents", "index.json"), {});
    const todo = list.filter(
      (j) => !index[j.id] || index[j.id].stamp !== libStamp,
    );
    preparing = { running: true, done: 0, total: todo.length, ai: 0, ready: list.length - todo.length };
    for (const j of todo) {
      try {
        await makeDocuments(j.id, { useAi: false, stamp: libStamp });
        preparing.ready++;
      } catch {}
      preparing.done++;
      await new Promise((r) => setImmediate(r)); // the board stays quick while documents are made
    }
    if (AI_PROVIDERS.includes(settings.ai)) {
      // 1. AI reviews come with the job cards, like the Job Hunt Kit: every new job is reviewed once, best rule score
      //    first, up to the daily number (30 unless changed). Reviews last until the resume changes.
      const tried = readJson(reviewTriesFile, {});
      const left = Math.max(0, settings.reviewsPerDay - reviewsToday());
      const queue = queryList(board(), {
        province: settings.province,
        remote: settings.remote,
        minLabel: "Stretch",
        limit: 200,
      })
        .jobs.filter((j) => !reviewOf(j.id) && (tried[j.id] || 0) < 2)
        .slice(0, left);
      preparing.reviews = { done: 0, total: queue.length };
      for (const j of queue) {
        try {
          await review(j.id, { auto: true });
        } catch {
          tried[j.id] = (tried[j.id] || 0) + 1;
          writeJson(reviewTriesFile, tried);
        }
        preparing.reviews.done++;
      }
      // 2. AI-picked documents for the best jobs, skipping any the AI review said to Skip.
      const best = queryList(board(), {
        province: settings.province,
        remote: settings.remote,
        minLabel: "Good",
        limit: AI_PREP_LIMIT,
      }).jobs.filter(
        (j) =>
          readJson(join(dir, "documents", "index.json"), {})[j.id]?.picker ===
          "rules",
      );
      for (const j of best) {
        try {
          await makeDocuments(j.id, { useAi: true, stamp: libStamp });
          preparing.ai++;
        } catch {}
      }
      // 3. Career ideas on their own when the resume changes, and again each week.
      try {
        if (careerDue()) await career({ again: true });
      } catch (e) {
        log(`career ideas: ${e.message}`);
      }
    }
    preparing.running = false;
    if (prepAgain || documentStamp() !== prepStamp) {
      prepAgain = false;
      await prepareAll();
    }
  }

  // Updates
  let updateInfo = null,
    updateCheckedAt = 0;
  async function checkUpdate(force = false) {
    if (!force && Date.now() - updateCheckedAt < 6 * 3600e3) return updateInfo;
    updateCheckedAt = Date.now();
    try {
      const rel = await (deps.checkForUpdate || checkForUpdate)(VERSION);
      updateInfo = rel
        ? { available: true, version: rel.version, page: rel.page, rel }
        : { available: false };
    } catch (e) {
      updateInfo = { available: false, error: e.message };
    }
    return updateInfo;
  }
  async function installUpdate() {
    const info = await checkUpdate(true);
    if (!info?.available)
      throw err(409, "You already have the newest version.");
    // Installed from source (setup.ps1 / setup.sh): update the source folder itself, then restart.
    if (!insideExe && !deps.runInstaller) {
      const root =
        deps.sourceRoot || fileURLToPath(new URL("../../../", import.meta.url));
      let n;
      try {
        n = (deps.installSource || installSource)(
          await (deps.downloadUpdate || downloadUpdate)(info.rel, dir, {
            kind: "source",
          }),
          root,
        );
      } catch (e) {
        throw err(502, `The update wasn’t installed: ${e.message}`);
      }
      if (!deps.sourceRoot) {
        (deps.restart || restartFromSource)(root);
        setTimeout(() => process.exit(0), 1000);
      }
      return {
        installing: true,
        version: info.version,
        files: n,
        source: true,
      };
    }
    let file;
    try {
      file = await (deps.downloadUpdate || downloadUpdate)(info.rel, dir);
    } catch (e) {
      throw err(502, `The update wasn’t installed: ${e.message}`);
    }
    if (process.platform !== "win32" && !deps.runInstaller)
      return { manual: true, page: info.page };
    (deps.runInstaller || runInstaller)(file);
    if (!deps.runInstaller) setTimeout(() => process.exit(0), 1500); // let the installer replace this app
    return { installing: true, version: info.version };
  }

  const ob = onboarding(dir, {
    getSettings: () => settings,
    setSettings: (s) => {
      settings = cleanSettings(s);
      writeJson(settingsFile, settings);
      scored = null;
    },
    ask: deps.ask || ask,
  });
  // Scores for every job, worked out once and again whenever the jobs, resume or answers change.
  // The morning refresh scores in small batches (scoreAhead) so the board keeps answering while it works;
  // until it's done, the board shows the last scores it had.
  let scored = null,
    scoredKey = "",
    scoring = false;
  const scoreKey = () =>
    `${merged.length}|${pool?.meta.sha256}|${JSON.stringify(ob.profile())}|${JSON.stringify(ob.library())}`;
  function scorer() {
    const lib = ob.library(),
      prof = ob.profile();
    if (!lib?.entries || !prof.done) return withTrap;
    const ctx = makeContext(
      lib,
      existsSync(join(dir, "resume.txt"))
        ? readFileSync(join(dir, "resume.txt"), "utf8")
        : "",
      prof,
      settings.keywords,
    );
    // Only jobs that can reach the board get scored: from the last 14 days, or tracked, or pasted in. Older ones
    // never show (see jobs.mjs), and scoring them took most of the time (13,000 jobs with descriptions: ~18 s).
    const t = tracker(),
      since = Date.now() - (MAX_AGE_DAYS + 1) * 864e5;
    return (j) =>
      j.pasted || t[j.id] || !(Date.parse(j.postedAt || j.firstSeen) < since)
        ? withTrap({ ...j, match: scoreJob(j, ctx) })
        : withTrap(j);
  }
  function scoredJobs() {
    const key = scoreKey();
    if (scored && (key === scoredKey || scoring)) return scored;
    if (scoring) return merged.map(withTrap); // first start: list the jobs now, scores follow in a moment
    scored = merged.map(scorer());
    scoredKey = key;
    return scored;
  }
  async function scoreAhead() {
    const key = scoreKey();
    if (scored && key === scoredKey) return;
    scoring = true;
    try {
      const src = merged,
        one = scorer(),
        out = new Array(src.length);
      let lap = Date.now();
      for (let i = 0; i < src.length; i++) {
        out[i] = one(src[i]);
        if (Date.now() - lap > 40) {
          await new Promise((r) => setImmediate(r)); // let the board's requests through
          lap = Date.now();
        }
      }
      if (src === merged && key === scoreKey()) {
        scored = out;
        scoredKey = key;
      }
    } finally {
      scoring = false;
    }
  }

  // Once a job has an AI review, its call decides the label (like the Job Hunt Kit): Apply is Strong or Good, Stretch
  // stays Stretch, and Skip hides it (unless it's tracked). Jobs without a review keep the quick rule-based score.
  function reviewedJobs() {
    const all = readJson(reviewFile, {}),
      stamp = reviewStamp();
    return scoredJobs().map((j) => {
      const r = all[j.id];
      return r && r.stamp === stamp && j.match
        ? { ...j, match: fromReview(j.match, r) }
        : j;
    });
  }

  // One job's tailored resume and cover letter, saved under documents/ on this computer.
  async function makeDocuments(id, { useAi = true, stamp = "" } = {}) {
    const job = byId.get(id);
    if (!job) throw err(404, "no such job");
    const lib = withShared(dir, ob.library()), // the person's "built with someone else" ticks reach the letter's wording
      prof = ob.profile();
    if (!lib?.entries) throw err(409, "finish setup first: upload your resume");
    requireResumeContent(lib);
    const match = scoredJobs().find((j) => j.id === id)?.match || null;
    let order = [],
      picker = "rules",
      ai = null,
      note = "";
    const trap = findAiTrap(job.description);
    if (useAi && AI_PROVIDERS.includes(settings.ai)) {
      const askAi = deps.ask || ask;
      // As in the Job Hunt Kit: the AI writes the summary and letter and picks the lines; its draft is checked,
      // and redone once if it claims more than the resume shows.
      let problem = "";
      for (let attempt = 0; attempt < 2 && !ai; attempt++) {
        let answer;
        try {
          answer = await askAi(
            settings.ai,
            TAILOR_PROMPT(job, lib, prof, problem) + trapNote(trap),
            { timeoutMs: 300_000 },
          );
        } catch (e) {
          problem = problem || e.message;
          break;
        } // the AI itself failed: don't ask again
        try {
          let parsed;
          try {
            parsed = parseAiJson(answer);
          } catch {
            problem =
              "your reply was not valid JSON. Reply with only the JSON object, with every quote inside a string escaped";
            continue;
          }
          const r = checkTailored(parsed, lib, prof, job);
          const hit = r.tailored && usesTrap(trap, JSON.stringify(r.tailored));
          if (hit) problem = `it used the posting's AI-trap phrase "${hit}"`;
          else if (r.tailored) ai = r.tailored;
          else problem = r.problem;
        } catch (e) {
          problem = problem || e.message;
          break;
        }
      }
      if (ai) picker = settings.ai;
      else {
        if (problem)
          note = `The AI's draft was set aside (${problem}), so these use your own lines in the best order.`;
        // Fallback: the AI only orders the person's own lines.
        try {
          const known = new Set(
            lib.entries.flatMap((e) =>
              e.bullets.filter((b) => !b.flagged).map((b) => b.id),
            ),
          );
          order = (
            parseAiJson(await askAi(settings.ai, PICK_PROMPT(job, lib)))
              .order || []
          ).filter((x) => known.has(x));
          if (order.length) picker = `${settings.ai} (order only)`;
        } catch {
          order = [];
        }
      }
    }
    const plan = planResume(lib, job, { order, ai, profile: ob.profile(), cities: employerCityIndex() });
    const letter = coverLetter(plan, job, match, prof);
    const folder = join(
      dir,
      "documents",
      fileSafe(`${job.company} - ${plan.headline}`) || fileSafe(id),
    );
    mkdirSync(folder, { recursive: true });
    const base = `${fileSafe(plan.name) || "Resume"}`;
    const files = {
      resume: `${base} - Resume - ${fileSafe(job.company)} - ${fileSafe(plan.headline)}.pdf`,
      letter: `${base} - Cover Letter - ${fileSafe(job.company)} - ${fileSafe(plan.headline)}.pdf`,
    };
    const resumeResult = renderResumeWithReport(plan);
    writeFileSync(join(folder, files.resume), resumeResult.pdf);
    writeFileSync(join(folder, files.letter), renderCoverLetter(plan, letter));
    const cantDraw = unsupported(`${JSON.stringify(plan)} ${letter.paragraphs.join(" ")}`);
    const fontNote = cantDraw.length
      ? `The resume font can't draw ${cantDraw.slice(0, 8).join(" ")}, so ${cantDraw.length > 1 ? "they show" : "it shows"} as "?" in the PDFs. Write ${cantDraw.length > 1 ? "them" : "it"} in Latin letters in your resume to fix this.`
      : "";
    const generationNote = [note, resumeResult.note, fontNote].filter(Boolean).join(" ");
    const made = {
      jobId: id,
      folder,
      files,
      picker,
      stamp: stamp || documentStamp(),
      createdAt: new Date().toISOString(),
      match,
      letter: letter.paragraphs,
      omitted: resumeResult.omitted,
      ...(generationNote ? { note: generationNote } : {}),
      ...(trap ? { aiTrap: trap } : {}),
    };
    const index = readJson(join(dir, "documents", "index.json"), {});
    index[id] = made;
    writeJson(join(dir, "documents", "index.json"), index);
    return made;
  }
  function documentFile(id, kind) {
    const made = readJson(join(dir, "documents", "index.json"), {})[id];
    if (made && made.stamp !== documentStamp())
      throw err(
        409,
        "Your resume library changed. Make the documents again to use the current content.",
      );
    if (!made || !made.files[kind]) throw err(404, "make the documents first");
    return {
      name: made.files[kind],
      bytes: readFileSync(join(made.folder, made.files[kind])),
    };
  }

  // Apply assistant: at most one session, and this is the only thing that makes it so. It fills a form in the
  // person's own Chrome and stops before Submit; there is no submit here. Nothing in this block logs: an answer,
  // a draft, a question or a `why` can ride in a session's state or in an error from the browser.
  let session = null,
    starting = null, // the session's start(): it settles only once any browser it was waiting on is dealt with
    closing = null; // one shared promise while a cancel is still disposing of the browser: that session still counts
  const ENDED_APPLY = new Set(["done", "failed", "cancelled"]);
  const applyLive = () => !!closing || (!!session && !ENDED_APPLY.has(session.state().state));
  // The tailored files for a job, or null when there are none for the CURRENT library (a moved stamp is "none",
  // not an error, so the session makes them again).
  function applyPaths(id) {
    const made = readJson(join(dir, "documents", "index.json"), {})[id];
    if (!made || made.stamp !== documentStamp() || !made.files?.resume) return null;
    // The letter is read against the person's CURRENT ticks for projects built with someone else (they may have
    // ticked after it was made, and an AI-written letter can say "I built" about a joint project). One that claims
    // such a project alone is not attached: a sentence nobody asked for, in the person's name, is worse than none.
    const claimed = made.files.letter ? soleClaim((made.letter || []).join("\n"), applyLibrary()) : null;
    return {
      resume: join(made.folder, made.files.resume),
      letter: made.files.letter && !claimed ? join(made.folder, made.files.letter) : null,
      ...(claimed
        ? { caution: `Your cover letter says you alone built ${claimed}, which you built with someone else, so it was not attached. Fix that sentence, make the documents again, and attach it yourself.` }
        : {}),
    };
  }
  // The library as the apply flow sees it: the person's ticks for projects built with someone else are laid on,
  // because checkDraft and the draft prompt only know a project is joint from `shared: true`.
  const applyLibrary = () => withShared(dir, ob.library());
  // The stored answers with the profile's own figures laid underneath: pay (a yearly figure, as the board shows
  // everywhere else) and the earliest start date. A stored answer always wins; nothing is written back.
  function applyAnswers() {
    const stored = readAnswers(dir);
    const p = ob.profile() || {};
    const fields = { ...stored.fields };
    const lay = (key, value) => { if (!fields[key] && value) fields[key] = { value: String(value), updatedAt: new Date(0).toISOString(), source: "profile" }; };
    lay("payFloor", yearly(p.payFloor, p.payFloorUnit));
    lay("payTarget", yearly(p.payGoal, p.payGoalUnit));
    lay("earliestStart", p.startDate);
    return { fields };
  }
  function startApply(id) {
    const job = byId.get(id);
    if (!job) throw err(404, "no such job");
    if (state.refreshing)
      throw err(409, "The job list is refreshing. Try again in a moment.");
    // The board making its documents writes documents/index.json, and so does the session; one at a time.
    if (preparing?.running)
      throw err(409, "The board is still making your resumes and cover letters (documents). Try again in a moment.");
    if (applyLive())
      throw err(409, "An application is already in progress. Finish or cancel it first.");
    const adapter = drivable(job);
    if (!adapter)
      throw err(422, "This job can't be filled in from here. Use the posting link and apply in your own browser.");
    session = createSession({
      dir,
      job,
      adapter,
      answers: applyAnswers,
      cdp: deps.cdp || (() => startChrome(dir)),
      documents: {
        paths: (j) => applyPaths(j.id),
        make: async (j) => {
          await makeDocuments(j.id, { useAi: false }); // never the AI: it would hold the browser back for minutes
          return applyPaths(j.id);
        },
      },
      draft: (question, { maxlength } = {}) =>
        answerFor(question, {
          dir,
          library: applyLibrary(),
          posting: job.description,
          employer: job.company,
          otherEmployers: Object.values(tracker()).map((e) => e?.company).filter(Boolean),
          maxlength,
          ask: (prompt) => (deps.ask || ask)(settings.ai, prompt),
        }),
    });
    starting = session.start().catch(() => {}); // start() never rejects; this keeps it that way
    return session.state();
  }
  async function applyContinue() {
    if (!session) throw err(409, "There is no application in progress.");
    return session.continue();
  }
  function applyAnswer(key, value) {
    if (!session) throw err(409, "There is no application in progress.");
    try {
      return session.answer(key, value);
    } catch (e) {
      throw err(400, refusal(e));
    }
  }
  // A store refusal names the key at most, never the value; anything else is replaced by a fixed sentence.
  const refusal = (e) =>
    /^answers: /.test(e?.message || "") ? String(e.message).slice(0, 200) : "That answer was not saved.";
  async function applyCancel() {
    if (!session) return { state: "idle", jobId: null };
    const s = session;
    // cancel() marks the session cancelled before it has finished closing Chrome, and returns at once while Chrome
    // is still starting (start() closes it later). So the session is closed only when both have settled, and every
    // cancel in the meantime waits on the same promise.
    closing ??= Promise.all([s.cancel(), starting])
      .catch(() => {})
      .finally(() => {
        closing = null;
        if (session === s) session = null;
      });
    await closing;
    return { state: "idle", jobId: null };
  }
  // Setup panel: the answers typed into every form, the answer bank seeded from old letters, and which projects
  // were built with someone else. Nothing here logs; a refusal names a key at most, never a value or a letter.
  // Every key in apply/keys.mjs has a writer: these twelve plus four here, and the pay figures and start date, which
  // come from the profile questions above (applyAnswers), so they are stated once.
  // The keys saveContactAnswers will write. The last seven are not on the setup page: the questions box asks
  // for one the first time a posting does, and saves it here so later pastes answer it themselves.
  const PANEL_KEYS = ["firstName", "lastName", "email", "phone", "addressLine", "city", "province", "postalCode", "country", "linkedin", "github", "portfolio", "noticePeriod", "earliestStart", "heardAbout", "willRelocate", "workedHereBefore", "relativesHere", "driversLicence", "willTravel", "onsiteDays", "commute", "accommodations"];
  const fixedRefusal = (e) => {
    throw err(400, /^(?:answers|seed|shared|bank): /.test(e?.message || "") ? String(e.message).slice(0, 200) : "That was not saved.");
  };
  const panel = {
    contactAnswers: () => Object.fromEntries(PANEL_KEYS.map((k) => [k, readAnswers(dir).fields[k]?.value ?? ""])),
    saveContactAnswers(body) {
      try {
        for (const k of PANEL_KEYS) {
          if (!Object.hasOwn(body ?? {}, k)) continue;
          const v = typeof body[k] === "string" ? body[k].trim() : "";
          if (v) writeAnswer(dir, k, v, "setup");
          else clearAnswer(dir, k);
        }
      } catch (e) {
        fixedRefusal(e);
      }
      return panel.contactAnswers();
    },
    seedLetters(body) {
      try {
        const letters = lettersFromFiles(Array.isArray(body?.files) ? body.files : []);
        return { ...seedFromLetters(dir, letters), read: letters.length, review: reviewList(dir) };
      } catch (e) {
        fixedRefusal(e);
      }
    },
    bankReview: () => ({ review: reviewList(dir) }),
    approveBank(body) {
      try {
        approveAnswer(dir, String(body?.key ?? ""), body?.text === undefined ? undefined : body.text, body?.employer === undefined ? undefined : String(body.employer));
      } catch (e) {
        fixedRefusal(e);
      }
      return { review: reviewList(dir) };
    },
    sharedProjects: () => ({ projects: projectList(dir, ob.library()), ...sharedStatus(dir) }),
    saveSharedProjects(body) {
      try {
        // An empty list replaces every tick, which turns the joint-project check off: it must be asked for.
        if (Array.isArray(body?.shared) && !body.shared.length && body.none !== true) throw new Error("shared: saving no projects at all needs to be confirmed");
        markShared(dir, body?.shared);
      } catch (e) {
        fixedRefusal(e);
      }
      return panel.sharedProjects();
    },
  };
  // Whether there is a Chrome to drive. A test or caller that supplies its own browser start counts as having one.
  const chromeFound = () => (deps.cdp ? true : !!(deps.findChrome || findChrome)());
  const applyState = () => (session ? session.state() : { state: "idle", jobId: null });

  // Tracker
  const trackerFile = join(dir, "tracker.json");
  const tracker = () => readJson(trackerFile, {});
  function track(id, entry) {
    if (!byId.has(id) && !tracker()[id]) throw err(404, "no such job");
    const all = tracker();
    const next = cleanEntry(entry, all[id]);
    if (!next.status && !next.notes && !next.followUp) delete all[id];
    else
      all[id] = {
        ...next,
        title: byId.get(id)?.title || all[id]?.title,
        company: byId.get(id)?.company || all[id]?.company,
      };
    writeJson(trackerFile, all);
    const kept = readJson(keptFile, []).filter((j) => j.id !== id);
    if (all[id] && byId.has(id))
      kept.unshift({
        ...byId.get(id),
        description: String(byId.get(id).description || "").slice(0, 20000),
      });
    writeJson(keptFile, kept.slice(0, 1000));
    return all[id] || {};
  }
  // Paste a link
  async function paste(url) {
    const { job, how } = await (deps.checkLink || checkLink)(url, {
      jobs: merged,
    });
    if (!byId.has(job.id)) {
      const list = readJson(pastedFile, []).filter((j) => j.id !== job.id);
      list.unshift({
        ...job,
        pastedAt: new Date().toISOString(), // a pasted job with no posting date expires 14 days after this
        description: String(job.description || "").slice(0, 20000),
      });
      writeJson(pastedFile, list.slice(0, 200));
      remerge();
      scored = null;
    }
    return {
      id: job.id,
      how,
      job: withTrap(scoredJobs().find((j) => j.id === job.id) || job),
    };
  }

  // Interview prep: questions for this job, answered with the person's own resume lines. AI questions are kept.
  async function prep(id, { useAi = true } = {}) {
    const job = byId.get(id);
    if (!job) throw err(404, "no such job");
    const lib = ob.library();
    if (!lib?.entries) throw err(409, "finish setup first: upload your resume");
    const cacheFile = join(dir, "prep.json");
    const cache = readJson(cacheFile, {});
    let extra = cache[id]?.questions || [];
    if (!extra.length && useAi && AI_PROVIDERS.includes(settings.ai)) {
      try {
        extra = cleanQuestions(
          parseAiJson(
            await (deps.ask || ask)(
              settings.ai,
              PREP_PROMPT(job, lib) + trapNote(findAiTrap(job.description)),
            ),
          ),
        );
        cache[id] = { questions: extra, at: new Date().toISOString() };
        writeJson(cacheFile, cache);
      } catch {
        extra = [];
      }
    }
    return buildPrep(
      lib,
      job,
      scoredJobs().find((j) => j.id === id)?.match || null,
      ob.profile(),
      { extraQuestions: extra },
    );
  }

  // AI review of one job: scores out of 10, requirements matched to evidence, gaps and an Apply / Stretch / Skip call.
  const reviewFile = join(dir, "reviews.json"),
    reviewTriesFile = join(dir, "review-tries.json");
  // Reviews follow the resume only, so changing an answer (or adding a role to the searches) doesn't redo them all.
  const reviewStamp = () =>
    createHash("sha256")
      .update("review-v1|" + JSON.stringify(ob.library()))
      .digest("hex");
  const reviewOf = (id) => {
    const r = readJson(reviewFile, {})[id];
    return r && r.stamp === reviewStamp() ? r : null;
  };
  const reviewsToday = () => {
    const d = new Date().toDateString();
    return Object.values(readJson(reviewFile, {})).filter(
      (r) => r.auto === true && new Date(r.at).toDateString() === d,
    ).length;
  };
  // The questions box: he pastes what the form actually asks, and every answer comes from his own material or
  // is handed back to him with a reason. `fields` is applyAnswers(), not readAnswers: pay and the start date
  // live only in the profile overlay laid under the stored answers.
  async function answerQuestions(id, text) {
    const job = byId.get(id);
    if (!job) throw err(404, "no such job");
    const answers = await answerBlock(text, {
      dir,
      library: applyLibrary(),
      posting: job.description,
      employer: job.company,
      otherEmployers: Object.values(tracker()).map((e) => e?.company).filter(Boolean),
      fields: applyAnswers().fields,
      ask: (prompt) => (deps.ask || ask)(settings.ai, prompt),
    });
    return { answers };
  }

  // One answer, saved from the box so a later paste answers that question itself. Goes through the same
  // allow-list the setup panel writes behind, so a key that is never stored stays never stored.
  function saveOneAnswer(key, value) {
    // saveContactAnswers walks PANEL_KEYS and skips what is not in the body, which is right for a whole form and
    // wrong for one answer: the box would report it saved having written nothing. So the key is checked here.
    if (!PANEL_KEYS.includes(key))
      throw err(400, `answers: ${String(key).slice(0, 40)} is not an answer B3spoken keeps.`);
    try {
      panel.saveContactAnswers({ [key]: value });
    } catch (e) {
      fixedRefusal(e);
    }
    return { key, value: String(value ?? "") };
  }

  // An answer he chose to keep, so the same question answers itself next time. Stored as his own words
  // (source "written"), which is exactly how answerBlock reads it back: a saved answer is re-checked against
  // whatever form it is used on, so keeping one is not a promise it fits the next employer.
  function keepAnswer(question, text) {
    const q = String(question ?? "").trim();
    const t = String(text ?? "").trim();
    if (!q || !t) throw err(400, "answers: there is nothing to keep.");
    try {
      writeEntry(dir, normaliseQuestion(q), { text: t, source: "written" });
    } catch (e) {
      fixedRefusal(e);
    }
    return { kept: true };
  }

  async function review(id, { again = false, auto = false } = {}) {
    const job = byId.get(id);
    if (!job) throw err(404, "no such job");
    if (!again) {
      const have = reviewOf(id);
      if (have) return have;
    }
    if (!AI_PROVIDERS.includes(settings.ai))
      throw err(
        409,
        "Connect ChatGPT (Codex) or Claude (Claude Code) in setup to use AI reviews.",
      );
    const resume = existsSync(join(dir, "resume.txt"))
      ? readFileSync(join(dir, "resume.txt"), "utf8")
      : "";
    if (!resume.trim())
      throw err(409, "finish setup first: upload your resume");
    let r = null,
      raw;
    for (let attempt = 0; attempt < 2 && !r; attempt++) {
      try {
        raw = await (deps.ask || ask)(
          settings.ai,
          REVIEW_PROMPT(job, resume, ob.profile()) +
            trapNote(findAiTrap(job.description)),
          { timeoutMs: 240_000 },
        );
      } catch (e) {
        throw err(502, `Your AI didn't answer: ${e.message}`);
      }
      try {
        r = cleanReview(parseAiJson(raw));
      } catch {
        r = null;
      }
    }
    if (!r) throw err(502, "The AI's review couldn't be read. Try again.");
    // An answer that uses an AI trap's phrase is dropped, so nothing pasted into an application gives it away.
    const trap = findAiTrap(job.description);
    if (trap) r.answers = r.answers.filter((x) => !usesTrap(trap, x.a));
    const all = readJson(reviewFile, {});
    all[id] = {
      ...r,
      at: new Date().toISOString(),
      by: settings.ai,
      stamp: reviewStamp(),
      auto,
    };
    writeJson(reviewFile, all);
    return all[id];
  }

  // Career ideas from the resume (strengths, titles, roles not yet considered, industries, better-paid paths),
  // each title checked against today's real postings for job counts and pay.
  const careerFile = join(dir, "career.json");
  // Ideas follow the resume only, so adding a suggested title to the searches doesn't throw them away.
  const careerStamp = () =>
    createHash("sha256")
      .update("career-v1|" + JSON.stringify(ob.library()))
      .digest("hex");
  let careerRun = null; // one AI run at a time (setup and the morning check can ask together)
  function career(opts = {}) {
    if (!careerRun)
      careerRun = careerOnce(opts).finally(() => {
        careerRun = null;
      });
    return careerRun;
  }
  async function careerOnce({ again = false } = {}) {
    let c = readJson(careerFile, null);
    if (again || !c || c.stamp !== careerStamp()) {
      if (!AI_PROVIDERS.includes(settings.ai))
        throw err(
          409,
          "Connect ChatGPT (Codex) or Claude (Claude Code) in setup to get career ideas.",
        );
      const resume = existsSync(join(dir, "resume.txt"))
        ? readFileSync(join(dir, "resume.txt"), "utf8")
        : "";
      if (!resume.trim())
        throw err(409, "finish setup first: upload your resume");
      let ideas = null;
      for (let attempt = 0; attempt < 2 && !ideas; attempt++) {
        let raw;
        try {
          raw = await (deps.ask || ask)(
            settings.ai,
            CAREER_PROMPT(
              resume,
              ob.profile(),
              yearsOfExperience(ob.library()),
            ),
            { timeoutMs: 240_000 },
          );
        } catch (e) {
          throw err(502, `Your AI didn't answer: ${e.message}`);
        }
        try {
          ideas = cleanCareer(
            parseAiJson(raw),
            yearsOfExperience(ob.library()),
          );
        } catch {
          ideas = null;
        }
      }
      if (!ideas)
        throw err(502, "The AI's career ideas couldn't be read. Try again.");
      c = {
        ...ideas,
        at: new Date().toISOString(),
        by: settings.ai,
        stamp: careerStamp(),
        answered: c?.answered || {},
      };
      writeJson(careerFile, c);
    }
    const prof = ob.profile();
    return {
      ...withMarket(c, merged, yearsOfExperience(ob.library())),
      searching: searchRoles(prof),
      years: yearsOfExperience(ob.library()),
    };
  }
  const careerDue = () => {
    const c = readJson(careerFile, null);
    return (
      !c ||
      c.stamp !== careerStamp() ||
      Date.now() - Date.parse(c.at || 0) > 7 * 864e5
    );
  };
  // The role switches (setup's last step and the "new role ideas" pop-up): saves which extra roles to search, and
  // remembers every idea the person was shown, so only roles they haven't seen yet count as new.
  function saveRoles({ extraRoles = [], seen = [] } = {}) {
    const clean = (l) =>
      (Array.isArray(l) ? l : [])
        .map((t) =>
          String(t || "")
            .replace(/[\u0000-\u001f]/g, " ")
            .trim()
            .slice(0, 80),
        )
        .filter(Boolean)
        .slice(0, 100);
    const prof = ob.profile(),
      on = clean(extraRoles);
    const saved = ob.saveProfile({ ...prof, extraRoles: on });
    const c = readJson(careerFile, null);
    if (c) {
      c.answered = { ...(c.answered || {}) };
      for (const t of [...clean(seen), ...on])
        c.answered[t.toLowerCase()] = on.some(
          (x) => x.toLowerCase() === t.toLowerCase(),
        )
          ? "yes"
          : "no";
      writeJson(careerFile, c);
    }
    if (saved.done) setTimeout(() => refresh().catch(() => {}), 50); // answer first, then fetch jobs for the new roles
    return { searching: searchRoles(saved), extraRoles: saved.extraRoles };
  }
  // Ideas the person hasn't been shown yet (and doesn't already search for).
  function newIdeas() {
    const c = readJson(careerFile, null);
    if (!c || c.stamp !== careerStamp()) return [];
    const have = new Set(searchRoles(ob.profile()).map((x) => x.toLowerCase())),
      asked = c.answered || {},
      out = new Set();
    return [
      ...(c.titles || []),
      ...(c.unexpected || []),
      ...(c.higherPay || []),
    ]
      .filter((t) => {
        const k = t.title.toLowerCase();
        if (have.has(k) || asked[k] || out.has(k)) return false;
        out.add(k);
        return true;
      })
      .map((t) => t.title);
  }
  const careerSaved = () => {
    const c = readJson(careerFile, null);
    return c && c.stamp === careerStamp()
      ? {
          ...withMarket(c, merged, yearsOfExperience(ob.library())),
          searching: searchRoles(ob.profile()),
          years: yearsOfExperience(ob.library()),
        }
      : null;
  };

  // One-click writing help (LinkedIn note, interview debrief, negotiation plan, offer letter review) by the person's AI.
  const draftsFile = join(dir, "drafts.json");
  async function draft(id, kind, values = {}) {
    const job = byId.get(id) || null;
    const t = tracker()[id];
    if (!job && !t) throw err(404, "no such job");
    if (!AI_PROVIDERS.includes(settings.ai))
      throw err(
        409,
        "Connect ChatGPT (Codex) or Claude (Claude Code) in setup to use this.",
      );
    let v;
    try {
      v = cleanDraftInput(kind, values);
    } catch (e) {
      throw err(e.status || 400, e.message);
    }
    const resume = existsSync(join(dir, "resume.txt"))
      ? readFileSync(join(dir, "resume.txt"), "utf8")
      : "";
    if (!resume.trim())
      throw err(409, "finish setup first: upload your resume");
    const j = job || { title: t.title, company: t.company, description: "" };
    const trap = findAiTrap(j.description);
    const prompt =
      draftPrompt(kind, v, {
        job: j,
        resume,
        profile: ob.profile(),
        track: t || {},
      }) + trapNote(trap);
    let text = "";
    for (let attempt = 0; attempt < 2 && !text; attempt++) {
      try {
        text = cleanDraft(
          await (deps.ask || ask)(settings.ai, prompt, { timeoutMs: 240_000 }),
        );
      } catch (e) {
        throw err(502, `Your AI didn't answer: ${e.message}`);
      }
      if (usesTrap(trap, text)) text = "";
    }
    if (!text)
      throw err(
        502,
        "The AI's answer was set aside (it followed the posting's AI trap). Try again.",
      );
    const item = {
      kind,
      title:
        DRAFTS[kind].title +
        (kind === "linkedin" ? ` to ${v.name || v.role}` : ""),
      text,
      at: new Date().toISOString(),
    };
    const all = readJson(draftsFile, {});
    all[id] = { ...(all[id] || {}), [kind]: item };
    writeJson(draftsFile, all);
    return item;
  }

  // Recruiter contacts (published emails only; Hunter.io with the person's own key) and a draft to send themselves.
  const secretsFile = join(dir, "secrets.json");
  async function contacts(id, { refresh: again = false } = {}) {
    const job = byId.get(id);
    if (!job) throw err(404, "no such job");
    const cacheFile = join(dir, "contacts.json");
    const cache = readJson(cacheFile, {});
    let found = !again && cache[id];
    if (!found) {
      found = await (deps.findContacts || findContacts)(job, {
        hunterKey: readJson(secretsFile, {}).hunterKey || "",
        log,
      });
      cache[id] = { ...found, at: new Date().toISOString() };
      writeJson(cacheFile, cache);
    }
    const lib = ob.library();
    const plan = lib?.entries
      ? planResume(lib, job, { profile: ob.profile(), cities: employerCityIndex() })
      : null;
    return {
      ...found,
      hunter: !!readJson(secretsFile, {}).hunterKey,
      draft: draftEmail(
        { name: lib?.contact?.name || "", contact: addressFor(lib?.contact?.lines || [], job, employerCityIndex()) },
        job,
        plan,
        found.contacts?.[0],
      ),
    };
  }
  function saveHunterKey(key) {
    const k = String(key || "").trim();
    if (k && !/^[A-Za-z0-9]{20,80}$/.test(k))
      throw err(400, "That doesn’t look like a Hunter.io API key.");
    const sec = readJson(secretsFile, {});
    if (k) sec.hunterKey = k;
    else delete sec.hunterKey;
    writeJson(secretsFile, sec);
    return { hunter: !!k };
  }

  // Import from the old Job Hunt Kit: answers, resume library and tracker. The kit folder is only read.
  function importKit(kitDir) {
    let kit;
    try {
      kit = readKit(String(kitDir || "").trim());
    } catch (e) {
      throw err(400, e.message);
    }
    const done = [];
    if (kit.library) {
      const text = libraryText(kit.library);
      writeFileSync(join(dir, "resume.txt"), text, { mode: 0o600 });
      writeJson(join(dir, "library.json"), {
        ...kit.library,
        roles: suggestRoles(text),
      });
      done.push(
        `your resume library (${kit.library.entries.reduce((n, e) => n + e.bullets.length, 0)} lines)`,
      );
    }
    const prof = ob.profile();
    writeJson(join(dir, "profile.json"), { ...kit.profile, done: prof.done });
    done.push("your answers (roles, pay, location, work authorization)");
    if (kit.tracker.items.length) {
      const list = readJson(pastedFile, []),
        have = new Set(list.map((j) => j.id));
      writeJson(
        pastedFile,
        [...kit.tracker.items.filter((j) => !have.has(j.id)), ...list].slice(
          0,
          500,
        ),
      );
      const t = tracker();
      for (const [id, e] of Object.entries(kit.tracker.entries))
        if (!t[id]) t[id] = e;
      writeJson(trackerFile, t);
      remerge();
      done.push(`${kit.tracker.items.length} tracked jobs`);
    }
    if (kit.ai) {
      settings = cleanSettings({ ...settings, ai: kit.ai });
      writeJson(settingsFile, settings);
    }
    scored = null;
    return { imported: done };
  }

  const desktop = {}; // how this copy is running (filled in by start())
  return {
    desktop,
    lastRefresh: () => state.lastRefresh,
    findKits: () => (deps.findKits || findKits)(undefined, dir),
    importKit,
    // Moved here by the kit's update: bring the kit's answers, library and tracker over once, on first start.
    // Only into a fresh B3spoken (no finished setup, no resume library), so nothing someone set up is overwritten.
    autoImportKit() {
      const hint = join(dir, KIT_HINT);
      const kitDir = hintedKit(dir);
      if (!kitDir) return null;
      const fresh =
        !ob.profile().done && !existsSync(join(dir, "library.json"));
      let result = null;
      if (fresh) {
        try {
          result = importKit(kitDir);
          log(
            `Brought over from your Job Hunt Kit: ${result.imported.join(", ")}.`,
          );
        } catch (e) {
          log("Could not import your Job Hunt Kit: " + e.message);
        }
      }
      try {
        renameSync(hint, join(dir, "kit-import.done.json"));
      } catch {}
      return result;
    },
    // "Start B3spoken when I sign in": saved as a setting and applied to the system's startup entry.
    autostart(on) {
      const want = on !== false;
      try {
        (deps.setAutostart || setAutostart)(dir, want);
      } catch (e) {
        throw err(500, `Couldn't change that: ${e.message}`);
      }
      settings = cleanSettings({ ...settings, autostart: want });
      writeJson(settingsFile, settings);
      return { on: want };
    },
    // "Check Job Bank now": test the connection; if it works, fetch Job Bank's jobs straight away.
    async checkJobBank() {
      const r = await (deps.checkJobBank || checkJobBank)({
        keyword: settings.keywords[0] || "software developer",
      });
      if (r.ok && !state.refreshing) refresh({ force: true }).catch(() => {});
      return { ...r, refreshing: r.ok };
    },
    // Health check: a plain PASS / WARN / FAIL list, each with what to do about it.
    async healthCheck() {
      const items = [],
        add = (status, name, text, fix = "") =>
          items.push({ status, name, text, ...(fix ? { fix } : {}) });
      const major = Number(process.versions.node.split(".")[0]);
      add(
        major >= 22 ? "PASS" : "FAIL",
        "B3spoken",
        `Version ${VERSION}, running on Node.js ${process.versions.node}.`,
        major >= 22
          ? ""
          : "Install Node.js 22 or newer from nodejs.org, then start B3spoken again.",
      );
      const lib = ob.library(),
        prof = ob.profile();
      const lines = lib?.entries
        ? lib.entries.reduce(
            (n, e) => n + e.bullets.filter((b) => !b.flagged).length,
            0,
          )
        : 0;
      if (!lib?.entries || !lines)
        add(
          "FAIL",
          "Your resume",
          "No usable resume lines yet, so documents can't be made.",
          "Open Edit setup and upload your resume (Word, PDF or pasted text).",
        );
      else {
        const flagged = lib.entries.reduce(
          (n, e) => n + e.bullets.filter((b) => b.flagged).length,
          0,
        );
        add(
          flagged ? "WARN" : "PASS",
          "Your resume",
          `${lib.entries.length} entries and ${lines} lines ready to use${flagged ? `; ${flagged} lines are waiting for you to check them and won't be used until you do` : ""}.`,
          flagged
            ? "Open Edit setup and confirm or fix the flagged lines."
            : "",
        );
      }
      // How the lines read, against common resume guidance. Advice only: B3spoken never rewrites them.
      if (lib?.entries?.length) {
        const c = noteCounts(lib);
        const say = [
          c["weak-opener"] && `${c["weak-opener"]} start with a weak verb (helped, worked on, was responsible for)`,
          c["first-person"] && `${c["first-person"]} use I or we`,
          c.long && `${c.long} run longer than two printed lines`,
          c["no-number"] && `${c["no-number"]} have no figure in them`,
          c["built-with-ai"] && `${c["built-with-ai"]} name an AI tool alongside what you built`,
        ].filter(Boolean);
        add(
          say.length ? "WARN" : "PASS",
          "How your lines read",
          say.length
            ? `Out of ${lines} lines: ${say.join("; ")}.`
            : "Your lines lead with the result and keep to a line or two.",
          say.length
            ? "Suggestions, not errors. Rewrite them yourself in Edit setup; B3spoken won't change your words. Only add a figure you can stand behind \u2014 an invented one is worse than none."
            : "",
        );
      }
      const noEmployer = lib?.entries ? entriesMissingEmployer(lib) : [];
      if (noEmployer.length)
        add(
          "WARN",
          "Jobs with no employer",
          `${noEmployer.length === 1 ? "One job names" : `${noEmployer.length} jobs name`} no employer: ${noEmployer.slice(0, 2).join("; ")}.`,
          "Applicant tracking systems file the next word as the company, so \u201cIntern, Lagos, Nigeria\u201d becomes a job at Lagos. Add the employer in Edit setup.",
        );
      add(
        prof.done ? "PASS" : "FAIL",
        "Your answers",
        prof.done
          ? `Looking for ${searchRoles(prof).join(", ") || "the roles your resume supports"}.`
          : "Setup isn't finished.",
        prof.done ? "" : "Open Edit setup and finish the questions.",
      );
      if (!pool)
        add(
          "FAIL",
          "Today's job list",
          "No job list on this computer yet.",
          "Check the internet connection, then press Refresh.",
        );
      else {
        const hours = (Date.now() - Date.parse(pool.meta.generatedAt)) / 3600e3;
        add(
          hours <= 36 ? "PASS" : "WARN",
          "Today's job list",
          `${pool.meta.count.toLocaleString()} jobs, built ${Math.max(0, Math.round(hours))} hours ago and checked against its SHA-256.`,
          hours <= 36
            ? ""
            : "Press Refresh to get the newest list. If it stays old, the daily scan may have failed on GitHub.",
        );
      }
      const jbProblem = state.problems.find((p) => /Job Bank/.test(p));
      if (offline || process.env.B3SPOKEN_SKIP_JOBBANK)
        add("WARN", "Job Bank", "Job Bank is switched off for this run.");
      else if (jbProblem)
        add(
          "WARN",
          "Job Bank",
          jbProblem,
          'Use "Check Job Bank now" on the board, with any VPN turned off.',
        );
      else if (jobBank)
        add(
          "PASS",
          "Job Bank",
          `${jobBank.jobs.length} postings from the last 14 days, fetched ${new Date(jobBank.fetchedAt).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" })}.`,
        );
      else add("WARN", "Job Bank", "Not fetched yet.", "Press Refresh.");
      const pick = settings.ai;
      if (pick === "none")
        add(
          "WARN",
          "Your AI",
          "No AI: documents use your own lines in the best order, without a written summary or letter.",
          "For full tailoring, open Edit setup and connect Claude (Claude Code) or ChatGPT (Codex).",
        );
      else if (pick === "chrome")
        add(
          "WARN",
          "Your AI",
          "Chrome's built-in AI isn't used for tailoring yet, so documents use your own lines in the best order.",
          "Connect Claude (Claude Code) or ChatGPT (Codex) in Edit setup for full tailoring.",
        );
      else {
        const found = ai || (await (deps.detect || detect)());
        const id =
          pick === "auto"
            ? Object.keys(found).find((k) => found[k].working)
            : pick;
        const a = id && found[id];
        // "auto" means none was picked in setup: B3spoken doesn't use an AI it found until the person chooses it.
        if (a?.working && pick === "auto")
          add(
            "WARN",
            "Your AI",
            `${a.label} is installed, but it isn't chosen, so B3spoken doesn't use it yet.`,
            `Open Edit setup and choose ${a.label} in the AI step.`,
          );
        else if (a?.working)
          add(
            "PASS",
            "Your AI",
            `${a.label} is installed (version ${String(a.version).replace(/\s*\(.*\)\s*$/, "")}).`,
            'If documents come out without a written summary, open Edit setup and use "Check it works" to sign in again.',
          );
        else
          add(
            "FAIL",
            "Your AI",
            a
              ? `${a.label} ${a.installed ? "is installed but didn't start" : "isn't installed"}.`
              : "No AI found on this computer.",
            'Open Edit setup and use "Install it for me", then "Sign in".',
          );
      }
      try {
        const f = join(dir, "documents", ".write-test");
        mkdirSync(join(dir, "documents"), { recursive: true });
        writeFileSync(f, "ok");
        add("PASS", "Your files", `Saved on this computer in ${dir}.`);
      } catch (e) {
        add(
          "FAIL",
          "Your files",
          `Can't save files in ${dir} (${e.code || e.message}).`,
          "Check that the folder exists and isn't read-only, or that your disk isn't full.",
        );
      }
      if (!deps.skipAutostartCheck) {
        const on = (deps.autostartOn || autostartOn)();
        if (desktop.autostartError)
          add(
            "FAIL",
            "Starts when you sign in",
            `Couldn't add B3spoken to your startup apps (${desktop.autostartError}).`,
            'Untick and tick "Start B3spoken when I sign in" below to try again, and send this message to the maintainer if it stays.',
          );
        else
          add(
            on ? "PASS" : "WARN",
            "Starts when you sign in",
            on
              ? "B3spoken starts in the background when you sign in, then gets the new jobs and makes documents for your best matches, so they're ready each morning."
              : "B3spoken only runs when you open it, so it won't get new jobs in the morning by itself.",
            on ? "" : 'Tick "Start B3spoken when I sign in" below.',
          );
      }
      if (desktop.mode === "window")
        add(
          "WARN",
          "Icon by the clock",
          "This copy of B3spoken was started with a window (from a terminal or an older shortcut), so it has no icon by the clock.",
          "Close that window, then open B3spoken from the Start menu.",
        );
      else if (desktop.mode === "background") {
        const t = desktop.tray || {};
        let log = "";
        try {
          log = readFileSync(join(dir, "tray.log"), "utf8")
            .trim()
            .split("\n")
            .slice(-3)
            .join(" ")
            .slice(0, 300);
        } catch {}
        if (t.running)
          add(
            "PASS",
            "Icon by the clock",
            "Running. Windows 11 puts new icons under the ^ arrow next to the clock; you can drag it onto the taskbar to keep it in view.",
          );
        else
          add(
            "FAIL",
            "Icon by the clock",
            `The icon closed${t.code != null ? ` (code ${t.code})` : ""}${t.error ? ` (${t.error})` : ""}${log ? `. Its log says: ${log}` : ""}.`,
            "B3spoken itself still works. Send this line to the maintainer.",
          );
      }
      const up = await checkUpdate();
      if (up?.available)
        add(
          "WARN",
          "Updates",
          `B3spoken ${up.version} is available; you have ${VERSION}.`,
          "Click Update now at the top of the board.",
        );
      else if (up?.error)
        add(
          "WARN",
          "Updates",
          `Couldn't check for updates (${up.error}).`,
          "Check the internet connection; it tries again later.",
        );
      else add("PASS", "Updates", "You have the newest version.");
      return {
        at: new Date().toISOString(),
        items,
        worst: items.some((i) => i.status === "FAIL")
          ? "FAIL"
          : items.some((i) => i.status === "WARN")
            ? "WARN"
            : "PASS",
      };
    },
    review,
    reviewOf,
    career,
    careerSaved,
    saveRoles,
    newIdeas,
    refresh,
    makeDocuments,
    documentFile,
    startApply,
    chromeFound,
    applyAnswers,
    answerQuestions,
    saveOneAnswer,
    keepAnswer,
    applyPaths,
    applyContinue,
    applyAnswer,
    applyCancel,
    applyLibrary,
    ...panel,
    paste,
    prep,
    prepareAll,
    draft,
    drafts: (id) => readJson(draftsFile, {})[id] || {},
    withTrap,
    checkUpdate,
    installUpdate,
    contacts,
    saveHunterKey,
    // One-click AI setup
    aiInstall: (provider) => {
      if (!AI_PROVIDERS.includes(provider)) throw err(400, "unknown AI");
      return (deps.startInstall || startInstall)(provider);
    },
    aiInstallStatus: () => installStatus(),
    aiSignIn: (provider) => {
      if (!AI_PROVIDERS.includes(provider)) throw err(400, "unknown AI");
      try {
        return (deps.openSignIn || openSignIn)(provider);
      } catch (e) {
        throw err(409, e.message);
      }
    },
    aiTest: async (provider) => {
      if (!AI_PROVIDERS.includes(provider)) throw err(400, "unknown AI");
      const r = await testAi(provider, deps.ask || ask);
      ai = await (deps.detect || detect)();
      return r;
    },
    aiDetect: async () => (ai = await (deps.detect || detect)()),
    tracker,
    track,
    dueCount: () => Object.values(tracker()).filter((e) => dueToday(e)).length,
    documentIndex: () =>
      Object.fromEntries(
        Object.entries(readJson(join(dir, "documents", "index.json"), {}))
          .filter(([, d]) => d.stamp === documentStamp())
          .map(([id, d]) => [
            id,
            { ...d.files, ...(d.note ? { note: d.note } : {}) },
          ]),
      ),
    documents: (id) =>
      readJson(join(dir, "documents", "index.json"), {})[id] || null,
    status: async () => {
      // A new resume or new answers: make the board's documents again (the board asks for status every few seconds).
      if (pool && !state.refreshing && !preparing?.running && !applyLive() && prepStamp && documentStamp() !== prepStamp)
        prepareAll().catch((e) => log(`preparing documents stopped: ${e.message}`));
      return {
      version: VERSION,
      ...state,
      update: updateInfo,
      preparing,
      apply: applyState(),
      chrome: chromeFound(),
      settings,
      newIdeas: newIdeas().length,
      pool: pool
        ? {
            count: pool.meta.count,
            generatedAt: pool.meta.generatedAt,
            sha256: pool.meta.sha256,
          }
        : null,
      jobBank: jobBank
        ? {
            count: jobBank.jobs.length,
            fetchedAt: new Date(jobBank.fetchedAt).toISOString(),
          }
        : null,
      jobs: merged.length,
      scores: !!scored, // the board can show jobs (yesterday's scores) while today's are worked out
      ai,
      };
    },
    jobs: () => {
      const t = tracker();
      return reviewedJobs().map((j) =>
        t[j.id] ? { ...j, track: t[j.id] } : j,
      );
    },
    ...ob,
    job: (id) => {
      const j = byId.get(id);
      return j
        ? withTrap({
            ...j,
            match: reviewedJobs().find((x) => x.id === id)?.match || null,
          })
        : null;
    },
    settings: () => settings,
    saveSettings(s) {
      settings = cleanSettings({ ...settings, ...s });
      writeJson(settingsFile, settings);
      scored = null;
      return settings;
    },
  };
}

const err = (status, message) => Object.assign(new Error(message), { status });

// Plain words for a Job Bank failure. Job Bank sometimes cuts connections it doesn't like (for example from cloud servers,
// VPNs or busy networks); B3spoken never disguises itself to get around that.
export function jobBankProblem(e, old) {
  const code = e?.code || "",
    msg = String(e?.message || "");
  const why = /ECONNRESET|socket hang up/i.test(code + msg)
    ? "Job Bank cut the connection"
    : /timed out|ETIMEDOUT/i.test(code + msg)
      ? "Job Bank took too long to answer"
      : /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ENETUNREACH/i.test(code + msg)
        ? "this computer couldn't reach Job Bank (check the internet connection)"
        : e?.status === 403
          ? "Job Bank refused the request (HTTP 403)"
          : e?.status === 429
            ? "Job Bank asked us to slow down"
            : `Job Bank didn't answer (${msg.slice(0, 80)})`;
  const kept = old?.jobs?.length
    ? ` Showing the ${old.jobs.length} Job Bank jobs from ${new Date(old.fetchedAt).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" })} instead.`
    : "";
  return `${why[0].toUpperCase()}${why.slice(1)}, so this refresh has no new Job Bank jobs; your other jobs are fine.${kept} Press Refresh to try again. If it keeps happening on a VPN or work network, try your home connection.`;
}

// Resume upload, the resume library, role checks and the onboarding answers.
export function onboarding(dir, { getSettings, setSettings, ask }) {
  const resumeFile = join(dir, "resume.txt"),
    libFile = join(dir, "library.json"),
    profileFile = join(dir, "profile.json");
  const resumeText = () =>
    existsSync(resumeFile) ? readFileSync(resumeFile, "utf8") : "";
  return {
    uploadResume({ filename = "", dataBase64, text } = {}) {
      let got;
      try {
        got =
          text != null
            ? extractText(
                Buffer.from(String(text).slice(0, 200_000), "utf8"),
                "pasted.txt",
              )
            : extractText(
                Buffer.from(String(dataBase64 || ""), "base64"),
                String(filename),
              );
      } catch (e) {
        throw err(400, `Couldn't read that file: ${e.message}`);
      }
      // Only a PDF can be a scanned picture. A short Word file or pasted text is judged by what's in it (below),
      // so a short resume with real experience isn't turned away with the wrong reason.
      if (!got.words)
        throw err(422, text != null ? "Paste the text of your resume first." : "No text came out of that file. Upload the Word version or paste the text instead.");
      if (!got.readable && got.kind === "pdf")
        throw err(
          422,
          "Very little text came out of that file (it may be a scanned picture). Upload the Word version or paste the text instead.",
        );
      const lib = buildLibrary(got.text);
      requireResumeContent(lib);
      writeFileSync(resumeFile, got.text, { mode: 0o600 });
      lib.roles = suggestRoles(got.text);
      lib.warnings = rulesWarnings(lib);
      writeJson(libFile, lib);
      return lib;
    },
    // Read it with the person's AI: the AI says where each part is, and only the resume's own words are kept
    // (resume/aireader.mjs). If the AI fails, B3spoken's own reading is kept and the answer says why.
    // Chrome's built-in AI runs in the setup page, so for it the page sends the answers it got (answers).
    async resumeWithAi(provider, answers) {
      const chrome = provider === "chrome";
      if (!AI_PROVIDERS.includes(provider) && !chrome)
        throw err(400, "pick ChatGPT (Codex), Claude (Claude Code) or Chrome's built-in AI");
      if (chrome && !Array.isArray(answers)) throw err(400, "send what Chrome's AI answered");
      const text = resumeText();
      if (!text) throw err(409, "upload a resume first");
      const { lib, ai, usedAi, warnings } = await readResume(text, chrome ? { provider, answers: answers.map(String) } : { provider, ask });
      const ruleRoles = suggestRoles(text);
      const aiRoles = (Array.isArray(ai?.roles) ? ai.roles : [])
        .slice(0, 8)
        .map((r) => ({
          title: String(r?.title || "").slice(0, 80),
          reason: String(r?.reason || "").slice(0, 160),
          fromAi: true,
        }))
        .filter((r) => r.title);
      lib.roles = [
        ...aiRoles,
        ...ruleRoles.filter(
          (r) =>
            !aiRoles.some(
              (a) => a.title.toLowerCase() === r.title.toLowerCase(),
            ),
        ),
      ].slice(0, 10);
      requireResumeContent(lib);
      lib.warnings = warnings;
      if (usedAi || !existsSync(libFile)) writeJson(libFile, lib);
      return lib;
    },
    // The prompts the setup page runs in Chrome's built-in AI, one per part of the resume.
    chromeReadPlan() {
      const text = resumeText();
      if (!text) throw err(409, "upload a resume first");
      return chromePlan(text);
    },
    library: () => readJson(libFile, null),
    // The person checks a flagged line: confirm it, or change the words themselves.
    updateBullet(id, { text, flagged } = {}) {
      const lib = readJson(libFile, null);
      if (!lib) throw err(409, "upload a resume first");
      const b = lib.entries.flatMap((e) => e.bullets).find((x) => x.id === id);
      if (!b) throw err(404, "no such line");
      if (text != null)
        b.text = String(text)
          .replace(/[\u0000-\u001f]/g, " ")
          .trim()
          .slice(0, 400);
      if (flagged === false) {
        b.flagged = false;
        b.checkedByYou = true;
      }
      if (flagged === true) b.flagged = true;
      writeJson(libFile, lib);
      return b;
    },
    checkRole: (target) =>
      checkTarget(resumeText(), String(target || "").slice(0, 80)),
    profile: () => cleanProfile(readJson(profileFile, {})),
    saveProfile(p) {
      const prof = cleanProfile(p);
      writeJson(profileFile, prof);
      if (prof.done)
        setSettings({
          ...getSettings(),
          keywords: searchRoles(prof),
          province: prof.province,
          remote: prof.remote,
        });
      return prof;
    },
  };
}

function openBrowser(url) {
  const [cmd, args] =
    process.platform === "win32"
      ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
      : process.platform === "darwin"
        ? ["open", [url]]
        : ["xdg-open", [url]];
  try {
    spawn(cmd, args, { detached: true, stdio: "ignore" })
      .on("error", () => {})
      .unref();
  } catch {}
}

// Starts the helper. If one is already running on this computer, just opens the board again.
export async function start(argv = process.argv.slice(2)) {
  const flag = (n) => argv.includes(n);
  const portArg = Number(argv[argv.indexOf("--port") + 1]) || 4748;
  const dir = ensureDir(dataDir());
  const running = readJson(join(dir, "helper.json"), null);
  if (running?.port && !flag("--new")) {
    try {
      const r = await fetch(`http://127.0.0.1:${running.port}/health`, {
        signal: AbortSignal.timeout(1500),
      });
      if (r.ok && (await r.json()).app === "b3spoken") {
        const url = `http://127.0.0.1:${running.port}/`;
        console.log(`B3spoken is already running at ${url}`);
        if (!flag("--no-open")) openBrowser(url);
        return null;
      }
    } catch {}
  }
  // Opened normally on Windows (shortcut, Start menu, setup): start again with no window, with an icon by the clock.
  // Tests and the command line keep the window by passing options (or --console).
  const plainStart = argv.length === 0;
  const win = process.platform === "win32";
  if (win && plainStart && !process.env.B3SPOKEN_CONSOLE) {
    relaunchHidden(dir);
    return null;
  }
  const app = createApp(dir, { offline: flag("--offline") });
  app.autoImportKit();
  const srv = createServer(app);
  const port = await srv.listen(portArg);
  writeJson(join(dir, "helper.json"), {
    port,
    pid: process.pid,
    startedAt: new Date().toISOString(),
  });
  const url = `http://127.0.0.1:${port}/`;
  app.desktop.url = url;
  const hidden = flag("--hidden");
  app.desktop.mode = !win ? "other" : hidden ? "background" : "window";
  if (win && hidden) {
    const showTray = (announce, tries = 0) => {
      try {
        const child = startTray(dir, { port, announce, fresh: tries === 0 });
        app.desktop.tray = {
          running: true,
          startedAt: new Date().toISOString(),
        };
        child.on?.("exit", (code) => {
          app.desktop.tray = {
            running: false,
            code,
            at: new Date().toISOString(),
          };
          if (tries < 2) setTimeout(() => showTray(false, tries + 1), 5000); // came back on its own, up to twice
        });
      } catch (e) {
        app.desktop.tray = { running: false, error: e.message };
      }
    };
    showTray(!flag("--no-open"));
  }
  // Keep the "start when I sign in" entry matching the setting (only for real use, not tests or one-off command lines).
  if (plainStart || hidden) {
    try {
      const want = app.settings().autostart !== false;
      if (want !== autostartOn()) setAutostart(dir, want);
    } catch (e) {
      app.desktop.autostartError = e.message;
      console.error(`couldn't update the startup entry: ${e.message}`);
    }
  }
  console.log(
    `B3spoken is running at ${url}\nYour files are in ${dir}\n${hidden ? "It runs in the background; use the icon by the clock to open or quit it." : "Keep this window open while you use B3spoken. Close it (or press Ctrl+C) to stop."}`,
  );
  if (!flag("--no-open")) openBrowser(url);
  app.refresh().catch((e) => console.error("refresh failed:", e.message));
  // Left running (or the computer woke from sleep): every 15 minutes, refresh if the last one is over 4 hours old,
  // so the new morning's jobs arrive even if the computer slept through the night.
  setInterval(() => {
    const last = Date.parse(app.lastRefresh?.() || 0) || 0;
    if (Date.now() - last > 4 * 3600e3) app.refresh().catch(() => {});
  }, 15 * 60e3).unref();
  app.checkUpdate().catch(() => {});
  process.on("SIGINT", () => srv.close().then(() => process.exit(0)));
  return srv;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  start().catch((e) => {
    console.error(`B3spoken couldn't start: ${e.message}`);
    process.exitCode = 1;
  });
