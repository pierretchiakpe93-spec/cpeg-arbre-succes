function examReviewStatusLabel(status) {
  if (status === 'accepted') return 'Acceptée';
  if (status === 'refused') return 'Refusée';
  return 'À examiner';
}

async function openTeacherExamForReview(index) {
  const row = teacherExamRows[index];
  if (!row || !supabaseClient) return;
  const { data: signed, error } = await supabaseClient.storage.from('school-exams').createSignedUrl(row.file_path, 300);
  if (error || !signed?.signedUrl) {
    notify('Ouverture impossible : ' + (error?.message || 'lien temporaire indisponible'));
    return;
  }
  window.open(signed.signedUrl, '_blank', 'noopener,noreferrer');
}

function examAnalysisList(items, emptyMessage) {
  const values = Array.isArray(items) ? items : [];
  if (!values.length) {
    const empty = document.createElement('p');
    empty.style.cssText = 'margin:6px 0;color:var(--muted)';
    empty.textContent = emptyMessage;
    return empty;
  }
  const list = document.createElement('ul');
  list.style.cssText = 'margin:6px 0 0;padding-left:20px';
  for (const item of values) {
    const li = document.createElement('li');
    li.style.margin = '5px 0';
    if (typeof item === 'string') li.textContent = item;
    else {
      const quote = item?.quote || item?.text || '';
      const suggestion = item?.suggestion || item?.correction || '';
      const reason = item?.reason || item?.explanation || '';
      li.textContent = [quote && '« ' + quote + ' »', suggestion && '→ ' + suggestion, reason].filter(Boolean).join(' ');
    }
    list.append(li);
  }
  return list;
}

async function analyzeTeacherExam(index, button, resultHost) {
  if (dbProfile?.role !== 'admin' || !supabaseClient) return;
  const row = teacherExamRows[index];
  if (!row) return;
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = 'Analyse en cours…';
  resultHost.hidden = false;
  resultHost.textContent = 'Extraction du texte puis vérification…';
  try {
    const { data, error } = await supabaseClient.functions.invoke('analyze-exam', {
      body: { submissionId: row.id }
    });
    if (error) {
      let detail = '';
      try {
        const response = error.context instanceof Response ? error.context.clone() : null;
        if (response) {
          const payload = await response.json();
          detail = typeof payload?.error === 'string' ? payload.error : '';
        }
      } catch { /* Keep the useful generic fallback below. */ }
      throw new Error(detail || error.message || 'erreur inconnue');
    }
    if (!data?.analysis) throw new Error(data?.error || 'Réponse d’analyse incomplète.');

    resultHost.replaceChildren();
    const heading = document.createElement('strong');
    heading.textContent = 'Résultat du contrôle';
    resultHost.append(heading);
    const summary = document.createElement('p');
    summary.style.margin = '6px 0';
    summary.textContent = data.analysis.summary || 'Analyse terminée.';
    resultHost.append(summary);

    const addSection = (label, items, emptyMessage) => {
      const section = document.createElement('div');
      section.style.marginTop = '9px';
      const title = document.createElement('strong');
      title.textContent = label;
      section.append(title, examAnalysisList(items, emptyMessage));
      resultHost.append(section);
    };
    addSection('Orthographe et formulation', data.analysis.language_issues, 'Aucune remarque repérée. Relisez tout de même le document.');
    addSection('Présentation et contenu', data.analysis.presentation_issues, 'Aucun problème évident repéré.');
    addSection('À vérifier dans le fichier', data.checks, 'Les informations principales sont présentes et le fichier est lisible.');
    if (Array.isArray(data.pagesWithoutText) && data.pagesWithoutText.length) {
      const note = document.createElement('p');
      note.style.cssText = 'margin:8px 0 0;color:var(--red)';
      note.textContent = 'Page(s) sans texte détecté : ' + data.pagesWithoutText.join(', ') + '. Vérifiez-les : elles peuvent contenir une image ou un schéma.';
      resultHost.append(note);
    }
    const disclaimer = document.createElement('p');
    disclaimer.style.cssText = 'margin:10px 0 0;color:var(--muted);font-size:11px';
    disclaimer.textContent = 'Contrôle automatique indicatif : vérifiez les remarques dans le document avant de prendre une décision.';
    resultHost.append(disclaimer);
  } catch (error) {
    resultHost.textContent = 'Analyse impossible : ' + (error?.message || 'erreur inconnue') + (row.file_name?.toLowerCase().endsWith('.doc') ? ' Les anciens fichiers .doc doivent être enregistrés en .docx ou PDF.' : '');
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
}

async function setTeacherExamReview(index, status) {
  if (dbProfile?.role !== 'admin' || !['accepted', 'refused'].includes(status)) return;
  const row = teacherExamRows[index];
  if (!row) return;
  let note = '';
  if (status === 'refused') {
    note = window.prompt('Indique le motif du refus. Il sera visible par l’enseignant :', row.review_note || '') ?? null;
    if (note === null) return;
    note = note.trim();
    if (!note) {
      notify('Le motif est nécessaire pour refuser une épreuve.');
      return;
    }
  }
  const { error } = await supabaseClient.from('teacher_exam_submissions').update({
    review_status: status,
    review_note: note,
    reviewed_by: dbUser.id,
    reviewed_at: new Date().toISOString()
  }).eq('school_id', dbProfile.school_id).eq('id', row.id);
  if (error) {
    notify('Décision non enregistrée : ' + error.message);
    return;
  }
  notify(status === 'accepted' ? 'Épreuve acceptée.' : 'Épreuve refusée et motif transmis.');
  await loadTeacherExamList();
}

window.addEventListener('DOMContentLoaded', () => {
  const loadOriginal = window.loadTeacherExamList;
  if (typeof loadOriginal !== 'function') return;
  let migrationWarningShown = false;
  window.loadTeacherExamList = async function () {
    // The original list renderer reads isTeacher outside its local scope.
    // Publish the current role as a global binding before it runs.
    window.isTeacher = dbProfile?.role === 'enseignant';
    await loadOriginal.apply(this, arguments);
    if (!teacherExamRows?.length || !supabaseClient || !dbProfile) return;
    const ids = teacherExamRows.map(row => row.id).filter(Boolean);
    if (!ids.length) return;
    const { data: reviews, error } = await supabaseClient.from('teacher_exam_submissions')
      .select('id,review_status,review_note,reviewed_at')
      .eq('school_id', dbProfile.school_id).in('id', ids);
    if (error) {
      if (dbProfile.role === 'admin' && !migrationWarningShown) {
        migrationWarningShown = true;
        const list = document.getElementById('teacherExamList');
        if (list) {
          const warning = document.createElement('p');
          warning.className = 'empty';
          warning.textContent = 'Validation désactivée. Appliquez la migration SQL exam_review_migration.sql dans Supabase.';
          list.prepend(warning);
        }
      }
      return;
    }
    const byId = new Map((reviews || []).map(review => [review.id, review]));
    teacherExamRows = teacherExamRows.map(row => ({ ...row, ...(byId.get(row.id) || {}) }));
    const cards = [...document.querySelectorAll('#teacherExamList article')];
    cards.forEach((card, index) => {
      const row = teacherExamRows[index];
      if (!row) return;
      const status = row.review_status || 'pending';
      const heading = card.querySelector('div');
      if (heading) {
        const badge = document.createElement('span');
        badge.className = 'badge ' + (status === 'accepted' ? 'good' : status === 'refused' ? 'danger' : '');
        badge.textContent = examReviewStatusLabel(status);
        heading.append(badge);
      }
      const note = document.createElement('p');
      note.style.cssText = 'margin:4px 0 8px;color:var(--muted);font-size:12px';
      note.textContent = status === 'refused' && row.review_note
        ? 'Motif du refus : ' + row.review_note
        : status === 'accepted'
          ? 'Validée par l’administration.'
          : 'En attente de validation par l’administration.';
      const existingInfo = card.querySelector('p');
      if (existingInfo) existingInfo.after(note);
      const actions = document.createElement('div');
      actions.style.cssText = 'display:flex;gap:7px;flex-wrap:wrap;margin-top:8px';
      const openButton = document.createElement('button');
      openButton.type = 'button';
      openButton.className = 'btn secondary';
      openButton.textContent = 'Ouvrir pour analyser';
      openButton.addEventListener('click', () => openTeacherExamForReview(index));
      actions.append(openButton);
      if (dbProfile.role === 'admin') {
        const analyzeButton = document.createElement('button');
        analyzeButton.type = 'button';
        analyzeButton.className = 'btn secondary';
        analyzeButton.textContent = 'Analyser avec l’IA';
        const analysis = document.createElement('div');
        analysis.hidden = true;
        analysis.style.cssText = 'width:100%;padding:10px;margin-top:6px;border:1px solid var(--line);border-radius:8px;font-size:13px;line-height:1.5;white-space:normal';
        analyzeButton.addEventListener('click', () => {
          if (!window.confirm('Le texte extrait de cette épreuve sera envoyé à Groq pour repérer des erreurs. Le fichier original reste dans Supabase. Continuer ?')) return;
          analyzeTeacherExam(index, analyzeButton, analysis);
        });
        actions.append(analyzeButton, analysis);
        const acceptButton = document.createElement('button');
        acceptButton.type = 'button';
        acceptButton.className = 'btn primary';
        acceptButton.textContent = 'Accepter';
        acceptButton.addEventListener('click', () => setTeacherExamReview(index, 'accepted'));
        const refuseButton = document.createElement('button');
        refuseButton.type = 'button';
        refuseButton.className = 'btn secondary';
        refuseButton.textContent = 'Refuser';
        refuseButton.addEventListener('click', () => setTeacherExamReview(index, 'refused'));
        actions.append(acceptButton, refuseButton);
      }
      card.append(actions);
    });
  };
});
