// Pro › En série : une seule réponse pour toutes les dépenses semblables restées sans justificatif.
import { dateFr, dateCourte, euros } from './coeur/texte.js';
import { jourOperation } from './coeur/rapprochement.js';
import { PERSO, annulerSerie, groupesSansJustificatif, regleDuGroupe, repondreEnSerie, seriesDonnees } from './coeur/series.js';

export function creerSeries({ M, operations, noter, rendre, dire, esc, btn, pluriel }) {
  // cochees : vos changements, par dépense ; retenir : groupes dont la réponse vaut aussi pour la suite.
  const S = { ouverts: new Set(), cochees: new Map(), retenir: new Set() };
  const groupes = () => groupesSansJustificatif(operations(), M.statuts, M.fournisseurs);
  // Un groupe de dépenses semblables est coché d'avance ; des dépenses sans rapport entre elles, non.
  const cochee = (g, o) => S.cochees.get(o.id) ?? !g.seules;
  const choisies = (g) => g.ops.filter((o) => cochee(g, o));

  function groupe(g) {
    const l = choisies(g), toutes = l.length === g.ops.length, regle = toutes && regleDuGroupe(g, operations(), M.statuts);
    const jours = [...new Set([g.ops[0], g.ops.at(-1)].map((o) => dateFr(jourOperation(o))))], n = l.length;
    const bouton = (texte, reponse, fort) => btn(texte, 'serie-repondre', { cle: g.cle, reponse }, fort).replace('>', n ? '>' : ' disabled>');
    return `<section class="bloc" data-groupe="${esc(g.cle)}" style="margin-bottom:24px"><h2>${esc(g.nom)} : ${g.ops.length}</h2>
      <p class="doux">${euros(g.total)} au total, ${jours.length > 1 ? `du ${jours[0]} au ${jours[1]}` : `le ${jours[0]}`}.${g.conseil ? ` ${esc(g.conseil)}` : ''}</p>
      <details data-serie="${esc(g.cle)}"${S.ouverts.has(g.cle) ? ' open' : ''}><summary class="lien" style="cursor:pointer">${g.seules ? 'Choisir les dépenses' : 'Voir ou décocher des dépenses'} (${pluriel(n, 'cochée')})</summary>
      <div class="tableau"><table><tbody>${g.ops.map((o) => `<tr><td><label class="case"><input type="checkbox" data-serie-op="${esc(o.id)}" aria-label="${esc(`${o.libelle}, ${euros(Math.abs(o.montant))}`)}"${cochee(g, o) ? ' checked' : ''}></label></td><td>${dateCourte(jourOperation(o))}</td><td class="libelle"><button type="button" class="lien" data-a="fiche" data-op="${esc(o.id)}">${esc(o.libelle)}</button></td><td class="nb">${euros(o.montant)}</td></tr>`).join('')}</tbody></table></div></details>
      ${regle ? `<label class="case"><input type="checkbox" data-serie-retenir="${esc(g.cle)}"${S.retenir.has(g.cle) ? ' checked' : ''}> Si « pas de facture », retenir aussi pour les prochaines fois (« ${esc(regle)} »)</label>` : ''}
      <div class="boutons">${bouton(`Pas de facture attendue${g.raison ? ` (${g.raison.toLowerCase()})` : ''}`, 'aucun', !!g.raison)}${g.cle === 'DEPOT' ? '' : `${bouton('Dépenses personnelles', 'perso')}${bouton('Tickets perdus', 'perdu')}`}</div></section>`;
  }

  function donnees() {
    const l = seriesDonnees(M.evenements, M.e), parId = new Map(M.e.operations.map((o) => [o.id, o]));
    if (!l.length) return '';
    return `<section class="bloc"><h2>Vos réponses en série</h2>${l.slice(0, 30).map((s) => {
      const quoi = s.regle ? `« ${s.regle} », et les prochaines fois` : `${pluriel(s.ops.length, 'dépense')}, dont ${parId.get(s.ops[0])?.libelle.slice(0, 40) ?? ''}`;
      return `<div class="ligne"><div class="libelle"><b>${esc(s.choix === 'perdu' ? 'Tickets perdus' : s.raison === PERSO ? 'Dépenses personnelles' : `Pas de facture attendue (${(s.raison ?? '').toLowerCase()})`)}</b><br><span class="doux">${esc(quoi)}, le ${dateFr(s.le.slice(0, 10))}</span></div>${btn('Annuler', 'serie-annuler', { serie: s.serie })}</div>`;
    }).join('')}</section>`;
  }

  return {
    vue() {
      const l = groupes(), n = l.reduce((t, g) => t + g.ops.length, 0);
      return `<p style="margin-bottom:18px">${n ? `${pluriel(n, 'opération')} sans justificatif, en ${pluriel(l.length, 'groupe')}. Une réponse vaut pour toutes les lignes cochées du groupe. Si vous comptez retrouver les factures, ne répondez rien. Chaque réponse s’annule en bas de la page.` : 'Plus aucune dépense sans justificatif.'}</p>${l.map(groupe).join('')}${donnees()}`;
    },
    cocher(t) {
      const d = t.dataset;
      if (d.serieOp) S.cochees.set(d.serieOp, t.checked); else if (d.serieRetenir) S.retenir[t.checked ? 'add' : 'delete'](d.serieRetenir); else return false;
      rendre();
      return true;
    },
    ouvrir(t) { const k = t.dataset?.serie; if (k && t.tagName === 'DETAILS') S.ouverts[t.open ? 'add' : 'delete'](k); },
    actions: {
      async 'serie-repondre'({ cle, reponse }) {
        const g = groupes().find((x) => x.cle === cle), ops = g ? choisies(g).map((o) => o.id) : [];
        if (!ops.length) return;
        const regle = ops.length === g.ops.length && S.retenir.has(cle) ? regleDuGroupe(g, operations(), M.statuts) : null;
        for (const id of ops) S.cochees.delete(id);
        S.retenir.delete(cle);
        await noter(...repondreEnSerie({ serie: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, ops, reponse, raison: g.raison, regle }));
        dire(`C’est noté pour ${pluriel(ops.length, 'opération')}. Pour annuler : en bas de la page.`);
      },
      async 'serie-annuler'({ serie }) {
        const s = seriesDonnees(M.evenements, M.e).find((x) => x.serie === serie);
        if (s) { await noter(...annulerSerie(s)); dire('Réponse annulée : ces dépenses sont de nouveau à justifier.'); }
      },
    },
  };
}
