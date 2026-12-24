<?php
/**
 * The queued job that publishes a scheduled article or event
 * (see scheduled-publish.php). Trying again is harmless.
 */

defined('ABSPATH') || exit;

class CDCF_Publish_Job extends \Soderlind\RedisQueue\Jobs\Abstract_Base_Job
{
    protected int $timeout = 120;
    protected int $retry_attempts = 3;
    protected array $retry_backoff = [60, 300, 900];

    public function get_job_type()
    {
        return CDCF_PUBLISH_JOB;
    }

    public function execute()
    {
        cdcf_publish_when_due((int) $this->get_payload_value('post_id'));
        return $this->success();
    }
}

/** Registered on `redis_queue_create_job` from functions.php. */
function cdcf_publish_create_job($job, $type, $payload) {
    return $type === CDCF_PUBLISH_JOB ? new CDCF_Publish_Job((array) $payload) : $job;
}
