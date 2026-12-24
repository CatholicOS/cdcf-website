<?php
/**
 * Council review — the queued translation of a submission (translation.php).
 */

defined('ABSPATH') || exit;

class CDCF_Review_Translation_Job extends \Soderlind\RedisQueue\Jobs\Abstract_Base_Job
{
    protected int $timeout = 180;
    protected int $retry_attempts = 2;
    protected array $retry_backoff = [30, 120];

    public function get_job_type()
    {
        return CDCF_REVIEW_TRANSLATION_JOB;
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
        $done = cdcf_review_translate_submission(
            (int) $this->get_payload_value('project_id'),
            (string) $this->get_payload_value('lang')
        );
        if (!$done) {
            // Throwing hands the job back to the queue for a retry.
            throw new \RuntimeException('a submission could not be translated');
        }
        return $this->success();
    }
}

/** Registered on `redis_queue_create_job` from functions.php. */
function cdcf_review_create_translation_job($job, $type, $payload) {
    return $type === CDCF_REVIEW_TRANSLATION_JOB ? new CDCF_Review_Translation_Job((array) $payload) : $job;
}
