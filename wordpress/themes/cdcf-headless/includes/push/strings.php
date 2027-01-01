<?php
/**
 * Web Push — notification titles, in the member's language. The body of a
 * notification is the project title; nothing from reviews or discussion
 * is ever sent to a push service.
 */

defined('ABSPATH') || exit;

/** @return array<string, array<string, string>> language => event type => title */
function cdcf_push_review_labels(): array {
    return [
        'en' => [
            'submission_received' => 'New submission',
            'referral_received'   => 'New referral',
            'submitter_answered'  => 'Submitter answered',
            'decision_recorded'   => 'Decision recorded',
            'admin_override'      => 'Published by an administrator',
            'reply_posted_to_you' => 'New reply to your review',
            'reply_posted'        => 'New reply to a review',
            'review_posted'       => 'New review',
            'review_edited'       => 'Review edited',
            'vote_changed'        => 'Vote changed',
            'discussion_posted'   => 'New discussion post',
            'attachment_added'    => 'New attachment',
            'question_sent'       => 'Question sent to the submitter',
        ],
        'it' => [
            'submission_received' => 'Nuova proposta',
            'referral_received'   => 'Nuova segnalazione',
            'submitter_answered'  => 'Il proponente ha risposto',
            'decision_recorded'   => 'Decisione registrata',
            'admin_override'      => 'Pubblicato da un amministratore',
            'reply_posted_to_you' => 'Nuova risposta alla tua revisione',
            'reply_posted'        => 'Nuova risposta a una revisione',
            'review_posted'       => 'Nuova revisione',
            'review_edited'       => 'Revisione modificata',
            'vote_changed'        => 'Voto modificato',
            'discussion_posted'   => 'Nuovo messaggio nella discussione',
            'attachment_added'    => 'Nuovo allegato',
            'question_sent'       => 'Domanda inviata al proponente',
        ],
        'es' => [
            'submission_received' => 'Nueva propuesta',
            'referral_received'   => 'Nueva recomendación',
            'submitter_answered'  => 'El proponente respondió',
            'decision_recorded'   => 'Decisión registrada',
            'admin_override'      => 'Publicado por un administrador',
            'reply_posted_to_you' => 'Nueva respuesta a su revisión',
            'reply_posted'        => 'Nueva respuesta a una revisión',
            'review_posted'       => 'Nueva revisión',
            'review_edited'       => 'Revisión editada',
            'vote_changed'        => 'Voto modificado',
            'discussion_posted'   => 'Nuevo mensaje en la discusión',
            'attachment_added'    => 'Nuevo archivo adjunto',
            'question_sent'       => 'Pregunta enviada al proponente',
        ],
        'fr' => [
            'submission_received' => 'Nouvelle proposition',
            'referral_received'   => 'Nouvelle recommandation',
            'submitter_answered'  => 'Le proposant a répondu',
            'decision_recorded'   => 'Décision enregistrée',
            'admin_override'      => 'Publié par un administrateur',
            'reply_posted_to_you' => 'Nouvelle réponse à votre évaluation',
            'reply_posted'        => 'Nouvelle réponse à une évaluation',
            'review_posted'       => 'Nouvelle évaluation',
            'review_edited'       => 'Évaluation modifiée',
            'vote_changed'        => 'Vote modifié',
            'discussion_posted'   => 'Nouveau message dans la discussion',
            'attachment_added'    => 'Nouvelle pièce jointe',
            'question_sent'       => 'Question envoyée au proposant',
        ],
        'pt' => [
            'submission_received' => 'Nova proposta',
            'referral_received'   => 'Nova indicação',
            'submitter_answered'  => 'O proponente respondeu',
            'decision_recorded'   => 'Decisão registada',
            'admin_override'      => 'Publicado por um administrador',
            'reply_posted_to_you' => 'Nova resposta à sua avaliação',
            'reply_posted'        => 'Nova resposta a uma avaliação',
            'review_posted'       => 'Nova avaliação',
            'review_edited'       => 'Avaliação editada',
            'vote_changed'        => 'Voto alterado',
            'discussion_posted'   => 'Nova mensagem na discussão',
            'attachment_added'    => 'Novo anexo',
            'question_sent'       => 'Pergunta enviada ao proponente',
        ],
        'de' => [
            'submission_received' => 'Neuer Vorschlag',
            'referral_received'   => 'Neue Empfehlung',
            'submitter_answered'  => 'Antwort des Einreichenden',
            'decision_recorded'   => 'Entscheidung erfasst',
            'admin_override'      => 'Von einem Administrator veröffentlicht',
            'reply_posted_to_you' => 'Neue Antwort auf Ihre Bewertung',
            'reply_posted'        => 'Neue Antwort auf eine Bewertung',
            'review_posted'       => 'Neue Bewertung',
            'review_edited'       => 'Bewertung bearbeitet',
            'vote_changed'        => 'Stimme geändert',
            'discussion_posted'   => 'Neuer Diskussionsbeitrag',
            'attachment_added'    => 'Neuer Anhang',
            'question_sent'       => 'Frage an den Einreichenden gesendet',
        ],
    ];
}

/** @return array<string, array<string, string>> language => notice kind => title */
function cdcf_push_notice_labels(): array {
    return [
        'en' => [
            'new_article'          => 'New article',
            'translation_complete' => 'Translation finished',
            'translation_failed'   => 'Translation failed',
            'comment_waiting'      => 'A comment waits for your approval',
            'comment_posted'       => 'New comment on your article',
            'comment_reply'        => 'New answer to your comment',
            'comment_approved'     => 'Your comment was published',
        ],
        'it' => [
            'new_article'          => 'Nuovo articolo',
            'translation_complete' => 'Traduzione completata',
            'translation_failed'   => 'Traduzione non riuscita',
            'comment_waiting'      => 'Un commento attende la tua approvazione',
            'comment_posted'       => 'Nuovo commento al tuo articolo',
            'comment_reply'        => 'Nuova risposta al tuo commento',
            'comment_approved'     => 'Il tuo commento è stato pubblicato',
        ],
        'es' => [
            'new_article'          => 'Nuevo artículo',
            'translation_complete' => 'Traducción terminada',
            'translation_failed'   => 'La traducción falló',
            'comment_waiting'      => 'Un comentario espera tu aprobación',
            'comment_posted'       => 'Nuevo comentario en tu artículo',
            'comment_reply'        => 'Nueva respuesta a tu comentario',
            'comment_approved'     => 'Tu comentario se ha publicado',
        ],
        'fr' => [
            'new_article'          => 'Nouvel article',
            'translation_complete' => 'Traduction terminée',
            'translation_failed'   => 'La traduction a échoué',
            'comment_waiting'      => 'Un commentaire attend votre approbation',
            'comment_posted'       => 'Nouveau commentaire sur votre article',
            'comment_reply'        => 'Nouvelle réponse à votre commentaire',
            'comment_approved'     => 'Votre commentaire a été publié',
        ],
        'pt' => [
            'new_article'          => 'Novo artigo',
            'translation_complete' => 'Tradução concluída',
            'translation_failed'   => 'A tradução falhou',
            'comment_waiting'      => 'Um comentário aguarda a sua aprovação',
            'comment_posted'       => 'Novo comentário ao seu artigo',
            'comment_reply'        => 'Nova resposta ao seu comentário',
            'comment_approved'     => 'O seu comentário foi publicado',
        ],
        'de' => [
            'new_article'          => 'Neuer Artikel',
            'translation_complete' => 'Übersetzung abgeschlossen',
            'translation_failed'   => 'Übersetzung fehlgeschlagen',
            'comment_waiting'      => 'Ein Kommentar wartet auf Ihre Freigabe',
            'comment_posted'       => 'Neuer Kommentar zu Ihrem Artikel',
            'comment_reply'        => 'Neue Antwort auf Ihren Kommentar',
            'comment_approved'     => 'Ihr Kommentar wurde veröffentlicht',
        ],
    ];
}
