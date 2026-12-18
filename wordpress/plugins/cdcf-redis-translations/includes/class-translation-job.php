<?php

use Soderlind\RedisQueue\Jobs\Abstract_Base_Job;

class CDCF_Translation_Job extends Abstract_Base_Job {

    protected int $timeout = 180;
    protected int $retry_attempts = 2;
    protected array $retry_backoff = [30, 120];

    public function get_job_type() {
        return 'cdcf_translation';
    }

    /**
     * redis-queue retries a job as a new one whose own attempt count
     * starts again at zero, so that count never reaches the limit and a
     * job that keeps failing retries forever. Count the attempts in the
     * payload instead, which the retried job carries over.
     */
    public function should_retry($exception, $attempt) {
        $attempt = max((int) $attempt, (int) ($this->payload['_cdcf_attempt'] ?? 0) + 1);
        $this->payload['_cdcf_attempt'] = $attempt;
        $retry = parent::should_retry($exception, $attempt);
        if (!$retry) {
            // The last automatic attempt has failed: only now is the
            // failure final, so a passing AI timeout notifies nobody.
            // A listener's error must not reach the queue's failure handling.
            try {
                do_action(
                    'cdcf_translation_gave_up',
                    (int) $this->get_payload_value('post_id'),
                    (string) $this->get_payload_value('target_lang'),
                    $exception instanceof \Throwable ? $exception->getMessage() : ''
                );
            } catch (\Throwable $e) {
                error_log('CDCF_Translation_Job: a cdcf_translation_gave_up listener failed – ' . $e->getMessage());
            }
        }
        return $retry;
    }

    public function get_retry_delay($attempt) {
        return parent::get_retry_delay(max((int) $attempt, (int) ($this->payload['_cdcf_attempt'] ?? 0)));
    }

    public function execute() {
        $post_id     = $this->get_payload_value('post_id');
        $source_id   = $this->get_payload_value('source_id');
        $target_lang = $this->get_payload_value('target_lang');

        if (!$post_id || !$source_id || !$target_lang) {
            throw new \RuntimeException('Missing required payload fields: post_id, source_id, target_lang');
        }

        if (!function_exists('cdcf_process_translation')) {
            throw new \RuntimeException('cdcf_process_translation() not available — is cdcf-headless theme active?');
        }

        // Which attempt this is, so the activity panel can tell a failure
        // that will be retried from the last one.
        update_post_meta((int) $post_id, '_cdcf_translation_attempt', (int) ($this->payload['_cdcf_attempt'] ?? 0) + 1);

        $result = cdcf_process_translation($post_id, $source_id, $target_lang);

        // Surface WP_Error so redis-queue's retry_attempts/retry_backoff engages.
        // Without throwing, OpenAI timeouts silently mark the job successful and
        // the translation post is never updated.
        if (is_wp_error($result) === true) {
            throw new \RuntimeException(sprintf(
                'cdcf_process_translation failed for post %d (%s): %s',
                (int) $post_id,
                esc_html((string) $target_lang),
                esc_html($result->get_error_message())
            ));
        }

        return $this->success([
            'post_id'     => $post_id,
            'target_lang' => $target_lang,
        ]);
    }
}

// Register the job type so redis-queue can deserialize it.
add_filter('redis_queue_create_job', function ($job, $type, $payload) {
    if ($type === 'cdcf_translation') {
        return new CDCF_Translation_Job($payload);
    }
    return $job;
}, 10, 3);
