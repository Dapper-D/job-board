// The no-submit guard. Every click candidate passes through isSubmit() before any mouse event is sent, so
// "B3spoken cannot submit an application" is a property of the code, not a promise. It THROWS on a submit
// control and returns nothing otherwise: there is no boolean to forget to check. It also throws on a malformed
// argument (undefined, a bare string): a guard that cannot read what it was given must fail closed.
//
// CALLER CONTRACT: `type` must be the RESOLVED DOM property (el.type), not the HTML attribute. A <button> with no
// type attribute submits its form by default and its el.type is "submit"; reading the attribute would see nothing.

// Same idea as fold() in ../tailor/guard.mjs (NFKC, strip invisible characters, collapse whitespace), kept as a
// separate copy because this one differs: it strips every Unicode format character (\p{Cf}), folds accents so
// "Téléverser"-style French matches either way, and turns snake/kebab/camelCase ids into words so
// "apply_button" and "applyNow" read as "apply button" and "apply now". If tailor's fold changes, revisit this.
const fold = (t, splitCamel = false) => {
  const s = String(t ?? '')
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .replace(/[\u180e\ufe00-\ufe0f]/g, '');
  return (splitCamel ? s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([a-zA-Z])(\d)|(\d)([a-zA-Z])/g, (m, a, b, c, d) => `${a ?? c} ${b ?? d}`) : s)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
};

// English and French wording for the control that sends the application. Deliberately wide: a wrongly blocked
// click costs the person one manual click; a wrongly allowed one sends an application they have not reviewed.
const RULES = [
  ['submit', /submit/],
  ['soumettre', /soumet/],
  ['send', /\bsend\b/],
  ['envoyer', /\benvoy\w*\b/],
  ['apply', /\bapply\b/], // Apply, Apply now (on the form page this is the submit button)
  ['postuler', /\bpostul\w*\b|\bcandidater\b/],
  ['finish', /\bfinish\b|\btermine[re]?\b|\bcomplete application\b/],
  ['confirm', /\bconfirm(?:er|e|ed)?\b|\bdone\b/],
  ['create', /\bcreate application\b/],
  ['valider', /\bvalide[re]?\b/],
  // Concatenated ids ("sendapplication", "applynow") have no boundary for the rules above; squash and look.
  ['squashed', /sendapp|applynow|applybutton|applybtn|applyfor/],
];

export function isSubmit(el) {
  if (!el || typeof el !== 'object' || Array.isArray(el)) throw new Error('no-submit guard [malformed]: expected an element description object');
  if (fold(el.type) === 'submit') throw new Error('no-submit guard [type]: control has type=submit');
  for (const field of ['label', 'value', 'ariaLabel', 'automationId']) {
    // Both readings: split camelCase (applyNow -> apply now) and plain (sUbMiT must still read as submit).
    const plain = fold(el[field]), words = fold(el[field], true);
    for (const text of new Set([plain, words, plain.replace(/ /g, '')])) {
      if (!text) continue;
      const hit = RULES.find(([, p]) => p.test(text));
      if (hit) throw new Error(`no-submit guard [${hit[0]}]: ${field} "${text.slice(0, 60)}" looks like a submit control`);
    }
  }
}
