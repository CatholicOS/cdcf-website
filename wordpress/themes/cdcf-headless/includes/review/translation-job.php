<?php
/**
 * Council review — the queued translation of a submission (translation.php).
 */

defined('ABSPATH') || exit;

class CDCF_Review_Translation_Job extends \Soderlind\RedisQueue\Jobs\Abstract_Base_Job
{
    use CDCF_Counts_Attempts;

    protected int $timeout = 180;
    protected int $retry_attempts = 2;
    protected array $retry_backoff = [30, 120];

    public function get_job_type()
    {
        return CDCF_REVIEW_TRANSLATION_JOB;
    }

    public function execute()
    {
        $done = cdcf_review_translate_submission(
            (int) $this->get_payload_value('project_id'),
            (string) $this->get_payload_value('lang'),
            (string) $this->get_payload_value('source')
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
