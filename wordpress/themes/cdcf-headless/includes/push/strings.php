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
            'reply_posted'        => 'New reply to your review',
        ],
        'it' => [
            'submission_received' => 'Nuova proposta',
            'referral_received'   => 'Nuova segnalazione',
            'submitter_answered'  => 'Il proponente ha risposto',
            'decision_recorded'   => 'Decisione registrata',
            'admin_override'      => 'Pubblicato da un amministratore',
            'reply_posted'        => 'Nuova risposta alla tua revisione',
        ],
        'es' => [
            'submission_received' => 'Nueva propuesta',
            'referral_received'   => 'Nueva recomendación',
            'submitter_answered'  => 'El proponente respondió',
            'decision_recorded'   => 'Decisión registrada',
            'admin_override'      => 'Publicado por un administrador',
            'reply_posted'        => 'Nueva respuesta a su revisión',
        ],
        'fr' => [
            'submission_received' => 'Nouvelle proposition',
            'referral_received'   => 'Nouvelle recommandation',
            'submitter_answered'  => 'Le proposant a répondu',
            'decision_recorded'   => 'Décision enregistrée',
            'admin_override'      => 'Publié par un administrateur',
            'reply_posted'        => 'Nouvelle réponse à votre évaluation',
        ],
        'pt' => [
            'submission_received' => 'Nova proposta',
            'referral_received'   => 'Nova indicação',
            'submitter_answered'  => 'O proponente respondeu',
            'decision_recorded'   => 'Decisão registada',
            'admin_override'      => 'Publicado por um administrador',
            'reply_posted'        => 'Nova resposta à sua avaliação',
        ],
        'de' => [
            'submission_received' => 'Neuer Vorschlag',
            'referral_received'   => 'Neue Empfehlung',
            'submitter_answered'  => 'Antwort des Einreichenden',
            'decision_recorded'   => 'Entscheidung erfasst',
            'admin_override'      => 'Von einem Administrator veröffentlicht',
            'reply_posted'        => 'Neue Antwort auf Ihre Bewertung',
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
        ],
        'it' => [
            'new_article'          => 'Nuovo articolo',
            'translation_complete' => 'Traduzione completata',
            'translation_failed'   => 'Traduzione non riuscita',
        ],
        'es' => [
            'new_article'          => 'Nuevo artículo',
            'translation_complete' => 'Traducción terminada',
            'translation_failed'   => 'La traducción falló',
        ],
        'fr' => [
            'new_article'          => 'Nouvel article',
            'translation_complete' => 'Traduction terminée',
            'translation_failed'   => 'La traduction a échoué',
        ],
        'pt' => [
            'new_article'          => 'Novo artigo',
            'translation_complete' => 'Tradução concluída',
            'translation_failed'   => 'A tradução falhou',
        ],
        'de' => [
            'new_article'          => 'Neuer Artikel',
            'translation_complete' => 'Übersetzung abgeschlossen',
            'translation_failed'   => 'Übersetzung fehlgeschlagen',
        ],
    ];
}
