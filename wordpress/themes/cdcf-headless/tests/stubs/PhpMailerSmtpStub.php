<?php

declare(strict_types=1);

namespace PHPMailer\PHPMailer;

/** Stands in for the SMTP class that WordPress ships. */
class SMTP
{
    public $Timeout = 300;
    public $Timelimit = 300;
    public $connectTimeout;

    public function connect($host, $port = null, $timeout = 30, $options = [])
    {
        $this->connectTimeout = $timeout;
        return true;
    }

    protected function get_lines()
    {
        return '250 OK';
    }

    public function read(): string
    {
        return $this->get_lines();
    }
}
