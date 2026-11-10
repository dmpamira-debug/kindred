<?php
declare(strict_types=1);

namespace App\Core;

/** An error with an HTTP status and a message that is safe to show to the user. */
class HttpError extends \RuntimeException
{
    public function __construct(public readonly int $status, string $message, public readonly ?array $details = null)
    {
        parent::__construct($message);
    }

    public static function badRequest(string $msg = 'Please check the details and try again.', ?array $details = null): self { return new self(400, $msg, $details); }
    public static function unauthorized(string $msg = 'Please sign in to continue.'): self { return new self(401, $msg); }
    public static function forbidden(string $msg = 'You do not have access to this.'): self { return new self(403, $msg); }
    public static function notFound(string $msg = 'We could not find that.'): self { return new self(404, $msg); }
    public static function conflict(string $msg): self { return new self(409, $msg); }
    public static function gone(string $msg): self { return new self(410, $msg); }
    public static function tooLarge(string $msg): self { return new self(413, $msg); }
    public static function tooMany(string $msg): self { return new self(429, $msg); }
}
