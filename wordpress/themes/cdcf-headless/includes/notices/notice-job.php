<?php
/**
 * Notices — the queued job: announce an article, or push one notice.
 */

defined('ABSPATH') || exit;

class CDCF_Notice_Job extends \Soderlind\RedisQueue\Jobs\Abstract_Base_Job
{
    protected int $timeout = 120;
    // No retries: a retry after a partly delivered broadcast would write its notices twice.
    protected int $retry_attempts = 0;
    protected array $retry_backoff = [60, 300, 900];

    public function get_job_type()
    {
        return CDCF_NOTICE_JOB;
    }

    /** Counted in the payload, as in CDCF_Review_Email_Job. */
    public function should_retry($exception, $attempt)
    {
        $attempt = max((int) $attempt, (int) ($this->payload['_cdcf_attempt'] ?? 0) + 1);
        $this->payload['_cdcf_attempt'] = $attempt;
        return parent::should_retry($exception, $attempt);
    }

    public function get_retry_delay($attempt)
    {
        return parent::get_retry_delay(max((int) $attempt, (int) ($this->payload['_cdcf_attempt'] ?? 0)));
    }

    public function execute()
    {
        $article = $this->get_payload_value('article');
        $push    = $this->get_payload_value('push');
        if (is_array($push)) {
            // A device push: best effort, never retried.
            if (function_exists('cdcf_push_deliver_notice')) {
                try {
                    cdcf_push_deliver_notice((int) ($push['user_id'] ?? 0), (int) ($push['notice_id'] ?? 0));
                } catch (\Throwable $e) {
                    error_log('[cdcf-push] queued notice raised an error');
                }
            }
            return $this->success();
        }
        if (is_array($article)) {
            cdcf_new_article_deliver((int) ($article['post_id'] ?? 0));
        }
        return $this->success();
    }
}

/** Registered on `redis_queue_create_job` from functions.php. */
function cdcf_notice_create_job($job, $type, $payload) {
    return $type === CDCF_NOTICE_JOB ? new CDCF_Notice_Job((array) $payload) : $job;
}
