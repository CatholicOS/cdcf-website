<?php
/**
 * General notices by email (new articles, the outcome of translations), for
 * readers who turned them on. Plain text, in the reader's language. A queued
 * job holds only the user and notice ids; the address and the text are worked
 * out when it runs, after asking the reader's settings again.
 */

defined('ABSPATH') || exit;

/** @return array<string, array<string, array{subject: string, body: string}>> language => notice kind => template */
function cdcf_notice_email_strings(): array {
    $footer = [
        'en' => "\n\nYou receive this email because of your notification settings on the Catholic Digital Commons Foundation website. Change them here:\n{settings}",
        'it' => "\n\nRicevi questa email in base alle tue impostazioni di notifica sul sito della Catholic Digital Commons Foundation. Modificale qui:\n{settings}",
        'es' => "\n\nRecibes este correo por tu configuración de notificaciones en el sitio de la Catholic Digital Commons Foundation. Cámbiala aquí:\n{settings}",
        'fr' => "\n\nVous recevez cet e-mail en raison de vos paramètres de notification sur le site de la Catholic Digital Commons Foundation. Modifiez-les ici :\n{settings}",
        'pt' => "\n\nRecebe este email devido às suas definições de notificação no site da Catholic Digital Commons Foundation. Altere-as aqui:\n{settings}",
        'de' => "\n\nSie erhalten diese E-Mail aufgrund Ihrer Benachrichtigungseinstellungen auf der Website der Catholic Digital Commons Foundation. Hier können Sie sie ändern:\n{settings}",
    ];
    $strings = [
        'en' => [
            'new_article'          => ['New article: {title}', "A new article has been published: \"{title}\".\n\n{link}"],
            'translation_complete' => ['Translation complete: {title}', "\"{title}\" has been translated.\n\n{link}"],
            'translation_failed'   => ['Translation failed: {title}', "\"{title}\" could not be translated. Language: {language}.\n\n{link}"],
            'comment_waiting'      => ['A comment waits for approval: {title}', "A comment on \"{title}\" waits for your approval.\n\n{link}"],
            'comment_posted'       => ['New comment: {title}', "There is a new comment on your article \"{title}\".\n\n{link}"],
            'comment_reply'        => ['New answer to your comment: {title}', "Someone answered your comment on \"{title}\".\n\n{link}"],
            'comment_approved'     => ['Your comment was published: {title}', "Your comment on \"{title}\" was approved and is now public.\n\n{link}"],
        ],
        'it' => [
            'new_article'          => ['Nuovo articolo: {title}', "È stato pubblicato un nuovo articolo: \"{title}\".\n\n{link}"],
            'translation_complete' => ['Traduzione completata: {title}', "\"{title}\" è stato tradotto.\n\n{link}"],
            'translation_failed'   => ['Traduzione non riuscita: {title}', "Non è stato possibile tradurre \"{title}\". Lingua: {language}.\n\n{link}"],
            'comment_waiting'      => ['Un commento attende approvazione: {title}', "Un commento a \"{title}\" attende la tua approvazione.\n\n{link}"],
            'comment_posted'       => ['Nuovo commento: {title}', "C'è un nuovo commento al tuo articolo \"{title}\".\n\n{link}"],
            'comment_reply'        => ['Nuova risposta al tuo commento: {title}', "Qualcuno ha risposto al tuo commento a \"{title}\".\n\n{link}"],
            'comment_approved'     => ['Il tuo commento è stato pubblicato: {title}', "Il tuo commento a \"{title}\" è stato approvato e ora è pubblico.\n\n{link}"],
        ],
        'es' => [
            'new_article'          => ['Nuevo artículo: {title}', "Se ha publicado un nuevo artículo: \"{title}\".\n\n{link}"],
            'translation_complete' => ['Traducción completada: {title}', "\"{title}\" se ha traducido.\n\n{link}"],
            'translation_failed'   => ['Traducción fallida: {title}', "No se ha podido traducir \"{title}\". Idioma: {language}.\n\n{link}"],
            'comment_waiting'      => ['Un comentario espera aprobación: {title}', "Un comentario sobre \"{title}\" espera tu aprobación.\n\n{link}"],
            'comment_posted'       => ['Nuevo comentario: {title}', "Hay un nuevo comentario sobre tu artículo \"{title}\".\n\n{link}"],
            'comment_reply'        => ['Nueva respuesta a tu comentario: {title}', "Alguien ha respondido a tu comentario sobre \"{title}\".\n\n{link}"],
            'comment_approved'     => ['Tu comentario se ha publicado: {title}', "Tu comentario sobre \"{title}\" ha sido aprobado y ya es público.\n\n{link}"],
        ],
        'fr' => [
            'new_article'          => ['Nouvel article : {title}', "Un nouvel article a été publié : « {title} ».\n\n{link}"],
            'translation_complete' => ['Traduction terminée : {title}', "« {title} » a été traduit.\n\n{link}"],
            'translation_failed'   => ['Échec de la traduction : {title}', "« {title} » n'a pas pu être traduit. Langue : {language}.\n\n{link}"],
            'comment_waiting'      => ['Un commentaire attend votre approbation : {title}', "Un commentaire sur « {title} » attend votre approbation.\n\n{link}"],
            'comment_posted'       => ['Nouveau commentaire : {title}', "Il y a un nouveau commentaire sur votre article « {title} ».\n\n{link}"],
            'comment_reply'        => ['Nouvelle réponse à votre commentaire : {title}', "Quelqu'un a répondu à votre commentaire sur « {title} ».\n\n{link}"],
            'comment_approved'     => ['Votre commentaire a été publié : {title}', "Votre commentaire sur « {title} » a été approuvé et est maintenant public.\n\n{link}"],
        ],
        'pt' => [
            'new_article'          => ['Novo artigo: {title}', "Foi publicado um novo artigo: \"{title}\".\n\n{link}"],
            'translation_complete' => ['Tradução concluída: {title}', "\"{title}\" foi traduzido.\n\n{link}"],
            'translation_failed'   => ['Falha na tradução: {title}', "Não foi possível traduzir \"{title}\". Idioma: {language}.\n\n{link}"],
            'comment_waiting'      => ['Um comentário aguarda aprovação: {title}', "Um comentário a \"{title}\" aguarda a sua aprovação.\n\n{link}"],
            'comment_posted'       => ['Novo comentário: {title}', "Há um novo comentário ao seu artigo \"{title}\".\n\n{link}"],
            'comment_reply'        => ['Nova resposta ao seu comentário: {title}', "Alguém respondeu ao seu comentário a \"{title}\".\n\n{link}"],
            'comment_approved'     => ['O seu comentário foi publicado: {title}', "O seu comentário a \"{title}\" foi aprovado e já é público.\n\n{link}"],
        ],
        'de' => [
            'new_article'          => ['Neuer Artikel: {title}', "Ein neuer Artikel wurde veröffentlicht: „{title}“.\n\n{link}"],
            'translation_complete' => ['Übersetzung abgeschlossen: {title}', "„{title}“ wurde übersetzt.\n\n{link}"],
            'translation_failed'   => ['Übersetzung fehlgeschlagen: {title}', "„{title}“ konnte nicht übersetzt werden. Sprache: {language}.\n\n{link}"],
            'comment_waiting'      => ['Ein Kommentar wartet auf Freigabe: {title}', "Ein Kommentar zu „{title}“ wartet auf Ihre Freigabe.\n\n{link}"],
            'comment_posted'       => ['Neuer Kommentar: {title}', "Es gibt einen neuen Kommentar zu Ihrem Artikel „{title}“.\n\n{link}"],
            'comment_reply'        => ['Neue Antwort auf Ihren Kommentar: {title}', "Jemand hat auf Ihren Kommentar zu „{title}“ geantwortet.\n\n{link}"],
            'comment_approved'     => ['Ihr Kommentar wurde veröffentlicht: {title}', "Ihr Kommentar zu „{title}“ wurde freigegeben und ist jetzt öffentlich.\n\n{link}"],
        ],
    ];
    $out = [];
    foreach ($strings as $lang => $kinds) {
        foreach ($kinds as $kind => [$subject, $body]) {
            $out[$lang][$kind] = ['subject' => $subject, 'body' => $body . $footer[$lang]];
        }
    }
    return $out;
}

/** Where a notice's email leads: its link, or the notifications page for one on the CMS. */
function cdcf_notice_email_link(string $link, string $lang): string {
    $host = strtolower((string) parse_url($link, PHP_URL_HOST));
    $cms  = strtolower((string) parse_url((string) site_url(), PHP_URL_HOST));
    if ($host === '' || $host === $cms || !preg_match('~^https?://~i', $link)) {
        return cdcf_notifications_url($lang);
    }
    return $link;
}

/**
 * Email one notice now. 'skipped' (which the queue does not retry) when the
 * notice or its item is gone, the article is no longer published, the
 * user is no longer told about the item's translations, or the reader turned the kind off or has no valid address.
 *
 * @return 'sent'|'skipped'|'failed'
 */
function cdcf_notice_deliver_email(int $user_id, int $notice_id): string {
    $notice = cdcf_notification_get($user_id, $notice_id);
    if ($notice === null) {
        return 'skipped';
    }
    $setting = cdcf_notification_kind($notice['kind']);
    $user    = get_userdata($user_id);
    $status  = get_post_status($notice['post_id']);
    if ($setting === null || !cdcf_notification_wants($user_id, $setting, 'email')
        || !$user || !is_email((string) $user->user_email)
        || $status === false || ($notice['kind'] === 'new_article' && $status !== 'publish')) {
        return 'skipped';
    }
    // The item need not be public: ask again who may be told about it.
    if ($setting === 'translations'
        && !in_array($user_id, cdcf_translation_notice_recipients($notice['post_id'], $notice['kind']), true)) {
        return 'skipped';
    }
    if (!cdcf_comment_notice_still_true($notice['kind'], $notice['data'], $user_id)) {
        return 'skipped';
    }
    $lang     = cdcf_reader_language($user_id);
    $template = cdcf_notice_email_strings()[$lang][$notice['kind']] ?? null;
    if ($template === null) {
        return 'skipped';
    }
    $names = ['en' => 'English', 'it' => 'Italiano', 'es' => 'Español', 'fr' => 'Français', 'pt' => 'Português', 'de' => 'Deutsch'];
    $code  = (string) ($notice['data']['lang'] ?? '');
    $map   = [
        '{title}'    => (string) ($notice['data']['title'] ?? ''),
        '{language}' => $names[$code] ?? $code,
        '{link}'     => cdcf_notice_email_link((string) ($notice['data']['link'] ?? ''), $lang),
        '{settings}' => cdcf_notification_settings_url($lang),
    ];
    if (!wp_mail((string) $user->user_email, strtr($template['subject'], $map), strtr($template['body'], $map))) {
        // Never log the address.
        error_log('[cdcf-notice] email could not be sent: ' . $notice['kind']);
        return 'failed';
    }
    return 'sent';
}

/**
 * An SMTP connection that ends at a deadline (on cdcf_push_clock()). PHPMailer
 * itself limits only each answer, to 300 seconds by default, so several slow
 * answers would add up.
 */
function cdcf_smtp_until(float $deadline): \PHPMailer\PHPMailer\SMTP {
    return new class ($deadline) extends \PHPMailer\PHPMailer\SMTP {
        public function __construct(private float $deadline) {
        }

        /** Whole seconds left, rounded up; 0 or less once the time is up. */
        private function left(): int {
            return (int) ceil($this->deadline - cdcf_push_clock());
        }

        public function connect($host, $port = null, $timeout = 30, $options = []) {
            $left = $this->left();
            return $left > 0 && parent::connect($host, $port, min($timeout, $left), $options);
        }

        protected function get_lines() {
            $left = $this->left();
            if ($left <= 0) {
                return ''; // No answer: PHPMailer gives the send up.
            }
            $this->Timeout = $this->Timelimit = $left;
            return parent::get_lines();
        }
    };
}

/**
 * Send one notice's email in this request, giving up at the deadline. The
 * mailer gets its own connection back afterwards, as WordPress uses one mailer
 * for every email of a request.
 */
function cdcf_notice_deliver_email_inline(int $user_id, int $notice_id, float $deadline): void {
    $restore = null;
    $limit   = static function ($mailer) use ($deadline, &$restore): void {
        $smtp    = $mailer->getSMTPInstance();
        $restore = static fn() => $mailer->setSMTPInstance($smtp);
        $mailer->setSMTPInstance(cdcf_smtp_until($deadline));
    };
    add_action('phpmailer_init', $limit, 20);
    try {
        cdcf_notice_deliver_email($user_id, $notice_id);
    } finally {
        remove_action('phpmailer_init', $limit, 20);
        if ($restore !== null) {
            $restore();
        }
    }
}

/**
 * Queue an email of a general notice to each recipient who asked for them.
 * Hooked on `cdcf_notification_written`. Without the queue they are sent
 * here, and stop once CDCF_PUSH_INLINE_BUDGET_SECONDS have passed, so that
 * publishing an article is not held up.
 *
 * @param list<int>       $user_ids
 * @param array<int, int> $ids_by_user user id => notice id
 */
function cdcf_notice_send_emails(string $kind, int $post_id, array $user_ids, array $ids_by_user = []): void {
    unset($post_id);
    $setting = cdcf_notification_kind($kind);
    if ($setting === null) {
        return;
    }
    $budget = null;
    foreach (array_unique(array_map('intval', $user_ids)) as $user_id) {
        $notice_id = (int) ($ids_by_user[$user_id] ?? 0);
        if ($user_id <= 0 || $notice_id <= 0 || !cdcf_notification_wants($user_id, $setting, 'email')) {
            continue;
        }
        // After one failed enqueue the rest are sent here without trying again.
        if ($budget === null && cdcf_review_enqueue_email(['notice' => ['user_id' => $user_id, 'notice_id' => $notice_id]])) {
            continue;
        }
        $budget ??= cdcf_push_inline_budget_start();
        if ($budget->remaining() <= 0) {
            $budget->skipped++;
            continue;
        }
        try {
            cdcf_notice_deliver_email_inline($user_id, $notice_id, $budget->deadline);
        } catch (\Throwable $e) {
            // Fixed message: exception text can carry addresses or SMTP details.
            error_log('[cdcf-notice] email raised an error');
        }
    }
    if ($budget !== null && $budget->skipped > 0) {
        error_log(sprintf('[cdcf-notice] inline email time budget spent; %d emails skipped', $budget->skipped));
    }
}
