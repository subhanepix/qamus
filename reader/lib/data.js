// A lighter start-up than engine.js's initEngine(): the reader needs only Hans Wehr's index (for
// meanings) and Buckwalter's morphology tables (for word readings), not the other dictionaries or
// Wiktionary. Fills the same `state` the shared engine functions read.
import { state, norm, DATA_ROOT, loadHw, hwHave } from '../../engine.js';

const pushMap = (m, k, v) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
let ready = null;

async function json(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
  return r.json();
}

/** Loads what the reader needs once; later calls return the same promise. onStep(name) reports progress. */
export function loadReaderData(onStep = () => {}) {
  if (ready) return ready;
  ready = (async () => {
    if (!state.HW) {
      const hi = await json(DATA_ROOT + 'hw/index.json');
      state.HW = {
        entries: hi.e.map(([id, w, isRoot, root, quran, tr]) => [id, w, null, isRoot, root, quran, tr]),
        forms: hi.f.map(([root, n, verb]) => [root, n, verb, null]),
        chunks: hi.chunks,
      };
      for (const e of state.HW.entries) {
        state.byId.set(e[0], e);
        if (!state.kids.has(e[4])) state.kids.set(e[4], []);
        if (e[0] !== e[4]) state.kids.get(e[4]).push(e);
        pushMap(state.hwNorm, norm(e[1]), e);
      }
      state.HW.forms.forEach(f => {
        pushMap(state.formsBy, f[0], f);
        if (f[2]) pushMap(state.formNorm, norm(f[2]), f);
      });
    }
    onStep('index');
    if (!state.M) {
      const m = await json(DATA_ROOT + 'morph.json');
      state.AB = new Set(m.AB); state.AC = new Set(m.AC); state.BC = new Set(m.BC);
      state.M = m;
    }
    onStep('morph');
    return state;
  })();
  ready.catch(() => { ready = null; });
  return ready;
}

/** Makes sure the Hans Wehr chunks holding these root ids are loaded (for meanings). */
export async function ensureHw(rootIds) {
  const need = [...new Set(rootIds.filter(id => id != null && !hwHave([id])))];
  if (need.length) await loadHw(need);
}
