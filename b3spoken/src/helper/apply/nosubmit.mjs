// The no-submit guard. Every click candidate passes through isSubmit() before any mouse event is sent, so
// "B3spoken cannot submit an application" is a property of the code, not a promise. It THROWS on a submit
// control and returns nothing otherwise: there is no boolean to forget to check.

// Same idea as the AI-trap guard in ../tailor/guard.mjs: wording that is written (or accidentally spelled) to
// slip past a plain match is folded away first. NFKC for fullwidth letters, zero-width and soft hyphens
// removed, whitespace collapsed. Accents are also dropped so "Téléverser"-style French matches either way.
const fold = (t) =>
  String(t ?? '')
    .normalize('NFKC')
    .replace(/[​-‍⁠﻿­]/g, '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

// English and French wording for the control that sends the application. Deliberately wide: a wrongly blocked
// click costs the person one manual click; a wrongly allowed one sends an application they have not reviewed.
const SUBMIT = [
  /submit/, // Submit, Submit application, Review and submit, submit_app_button, btn-submit
  /soumet/, // Soumettre, Soumettre la candidature
  /\bsend (?:my |your |the )?application\b|\bsendapplication\b/,
  /\benvoy\w* (?:ma|la|votre|mon|cette) candidature\b/,
  /\bapply\b/, // Apply, Apply now (on the form page this is the submit button)
  /\bpostuler\b/,
];

export function isSubmit(el) {
  if (!el || typeof el !== 'object') return;
  if (fold(el.type) === 'submit') throw new Error('no-submit guard: control has type=submit');
  for (const field of ['label', 'value', 'ariaLabel', 'automationId']) {
    const text = fold(el[field]);
    if (text && SUBMIT.some(p => p.test(text))) {
      throw new Error(`no-submit guard: ${field} "${text.slice(0, 60)}" looks like a submit control`);
    }
  }
}
