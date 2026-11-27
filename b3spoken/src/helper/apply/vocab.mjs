// The question vocabulary, pure (no I/O): which wording is an attestation, and which kind of question a
// free-text label asks. fields.mjs and bank.mjs both import from here, so the form-reading adapter can reach it
// without pulling in the file store. There is no second attestation list anywhere.
export const fold = t => String(t ?? '').normalize('NFKC').replace(/\p{Cf}/gu, '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Words only, for the attestation scan: ids like "workAuth" or "eeo[gender]" are split into words as well.
export const words = t => fold(String(t ?? '').replace(/([a-z])([A-Z])/g, '$1 $2')).replace(/[^a-z0-9]+/g, ' ').trim();

const ATTEST = /\b(sponsor\w*|visa|work (?:authori[sz]\w*|permit|eligib\w*)|authori[sz]ed to work|legally (?:authori[sz]ed|eligible|entitled)|eligible to work|right to work|citizen\w*|immigration|criminal|convict\w*|felony|misdemeanou?r|record suspension|pardon|references?|non compete|noncompete|reason for leaving|race|racial|ethnic\w*|hispanic|latino|gender|sex|veteran|disabilit\w*|disabled|sin|social insurance|social security|ssn|date of birth|birth ?date|birthday|salary history|current (?:salary|compensation|pay)|previous (?:salary|compensation)|eeo|eeoc|permission to work|permanent resident|residen(?:t|cy) status|legally able|able to work legally|employment eligibility|nationality|work auth\w*|workauth\w*|work status|immigration status|security clearance|clearance|(?:over|at least|older than) 18|18 (?:years|or older|or over|plus)|age of majority|confirm\w* (?:that )?(?:all |the )?(?:information|details|above|statements?|answers?)[a-z ]{0,30}|(?:i )?certify (?:that )?[a-z ]{0,30}(?:true|accurate|correct|complete))\b/;

// The one attestation list. Task 8 asks this instead of keeping its own vocabulary: true means "pause and ask
// the person", which is different from matchField's null-or-low-confidence "leave blank". Scans label, name, id, automationId.
export function isAttestation(node) {
  if (!node || typeof node !== 'object') return false;
  const scan = [node.label, node.name, node.id, node.automationId].map(words).join(' ');
  return ATTEST.test(scan) || ATTEST.test(scan.replace(/ /g, ''));
}


// A question that asks for a number or a rating: the answer is a form value, never prose to draft.
const PARAM = /\bhow (?:many|much|long)\b|\brate (?:your|yourself)\b|\bscale of\b|\bon a scale\b|\b\d\s*(?:-|to|\/)\s*\d{1,2}\b|\bproficiency\b|\blevel of (?:experience|proficiency|expertise)\b|\byears? of (?:experience|work)\b|\bnumber of years\b|\bself[- ]?(?:rate|assess)\w*/;

// A question for a fact the app may already hold (answers.json) or must ask the person: there is no resume
// evidence to check an invented start date or salary against, so these are never drafted. The caller fills them
// from the answer store when a key exists and pauses otherwise.
const FACTUAL_HARD = /\b(?:salary|compensation|pay|wage|rate)\s+(?:expectations?|requirements?|range|target)|\b(?:expected|desired|target|minimum)\s+(?:salary|compensation|pay|wage|rate)|\bsalary\b|\bhourly\b|^\s*(?:compensation|pay|rate)\s*[?:]?\s*$|\bwhen (?:can|could|are) you (?:start|begin|join|available)|\bhow soon (?:can|could) you\b|\bstart date\b|\b(?:earliest|available) (?:start|to start)\b|\bnotice period\b|\b(?:previously|formerly) (?:worked|employed)|\bworked (?:for|at|with) us\b|\bformer employee\b|\bcurrent employee\b|\brelatives?\b|\bfamily members?\b|\bknow anyone\b|\banyone (?:who )?(?:works?|working|employed)\b|\bemployed by\b|\bdriver'?s?'? ?licen[cs]e\b|\bdriving licen[cs]e\b|\bvalid licen[cs]e\b|\bvehicle\b|\b(?:have|own|drive|access to) (?:a |an |your own )?car\b|\b(?:able|willing|ready) to travel\b|\btravel (?:required|requirement|percentage)|\brelocat\w*/;
// Words that also turn up in ordinary behavioural prose ("improved site availability"): a prose cue beats these only.
const FACTUAL_SOFT = /\bavailab(?:le|ility)\b|\bon-?site\b|\bin[- ]?(?:the )?office\b|\bhybrid\b|\bcommut\w*|\baccommodations?\b|\brelated to\b/;
// "describe your availability" asks for the fact itself, so the cue does not rescue it; "describe a time you
// improved site availability" does not ask for the person's own availability, so it does.
const ASKS_SOFT = new RegExp(String.raw`^\s*(?:please\s+)?(?:describe|tell (?:us|me) about|explain|share|discuss|talk about)\s+your\s+(?:[a-z'-]+\s+){0,2}?(?:${FACTUAL_SOFT.source})`);
const PROSE_CUE = /^\s*(?:please\s+|can you\s+|could you\s+)?(?:describe|tell us|tell me|explain|why|what (?:interests|excites|motivates|attracts|draws)|share|give (?:us )?an example|walk us|talk about|discuss)\b/;

// Order matters. "attestation" first and always: an attestation worded like a number or a fact question ("how
// many years have you been authorized to work", "are you 18 or older") is still an attestation. The vocabulary is
// isAttestation's; there is no second attestation list here. Then "factual", then "parametrized", else "draftable".
export function classify(question) {
  const q = String(question ?? '');
  if (isAttestation({ label: q })) return 'attestation';
  const f = fold(q).replace(/[\u2019]/g, "'");
  if (FACTUAL_HARD.test(f) || (FACTUAL_SOFT.test(f) && (!PROSE_CUE.test(f) || ASKS_SOFT.test(f)))) return 'factual';
  if (PARAM.test(f)) return 'parametrized';
  return 'draftable';
}

