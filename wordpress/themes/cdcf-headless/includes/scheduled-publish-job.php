<?php
/**
 * The queued job that publishes a scheduled article or event, or (`translate`)
 * makes sure that a published article's translations were queued (see
 * scheduled-publish.php). Trying again is harmless.
 */

defined('ABSPATH') || exit;

class CDCF_Publish_Job extends \Soderlind\RedisQueue\Jobs\Abstract_Base_Job
{
    use CDCF_Counts_Attempts;

    protected int $timeout = 120;
    protected int $retry_attempts = 3;
    protected array $retry_backoff = [60, 300, 900];

    public function get_job_type()
    {
        return CDCF_PUBLISH_JOB;
    }

    public function execute()
    {
        $post_id = (int) $this->get_payload_value('post_id');
        $done    = $this->get_payload_value('translate')
            ? cdcf_queue_requested_translations($post_id)
            : cdcf_publish_when_due($post_id);
        if (!$done) {
            // Throwing hands the job back to the queue for a retry.
            throw new \RuntimeException('not done yet');
        }
        return $this->success();
    }
}

/** Registered on `redis_queue_create_job` from functions.php. */
function cdcf_publish_create_job($job, $type, $payload) {
    return $type === CDCF_PUBLISH_JOB ? new CDCF_Publish_Job((array) $payload) : $job;
}
