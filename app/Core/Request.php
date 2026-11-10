<?php
declare(strict_types=1);

namespace App\Core;

/** The current request, normalised: method, path (relative to the app), JSON/form body, query, headers, files. */
final class Request
{
    public string $method;
    public string $path;
    public array $query;
    public array $body = [];
    public array $files;
    public array $params = []; // route parameters
    public ?int $userId = null;
    public array $valid = []; // validated query values

    public function __construct(string $method, string $path, array $query, array $body, array $files)
    {
        $this->method = $method;
        $this->path = $path;
        $this->query = $query;
        $this->body = $body;
        $this->files = $files;
    }

    public static function capture(string $path): self
    {
        $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
        // Multipart uploads can only be POSTed in PHP, so the browser sends updates as POST + this header.
        $override = strtoupper($_SERVER['HTTP_X_HTTP_METHOD_OVERRIDE'] ?? '');
        if ($method === 'POST' && in_array($override, ['PATCH', 'PUT', 'DELETE'], true)) {
            $method = $override;
        }
        $body = [];
        $type = strtolower($_SERVER['CONTENT_TYPE'] ?? '');
        if (str_starts_with($type, 'application/json')) {
            $raw = file_get_contents('php://input', false, null, 0, 1024 * 1024 + 1);
            if ($raw !== false && strlen($raw) > 1024 * 1024) {
                throw HttpError::tooLarge('That request is too large.');
            }
            if ($raw !== false && trim($raw) !== '') {
                $decoded = json_decode($raw, true);
                if (!is_array($decoded)) {
                    throw HttpError::badRequest('The request could not be read.');
                }
                $body = $decoded;
            }
        } elseif (str_starts_with($type, 'multipart/form-data') || str_starts_with($type, 'application/x-www-form-urlencoded')) {
            $body = $_POST;
            // PHP silently drops uploads larger than post_max_size; tell the user instead of failing oddly.
            if (empty($_POST) && empty($_FILES) && (int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 0) {
                throw HttpError::tooLarge('That photo is too large. Please choose one under ' . round(Config::get('max_upload_bytes') / 1048576) . ' MB.');
            }
        }
        return new self($method, $path, $_GET, $body, $_FILES);
    }

    public function header(string $name): ?string
    {
        $key = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
        return isset($_SERVER[$key]) ? (string) $_SERVER[$key] : null;
    }

    public function ip(): string
    {
        return (string) ($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');
    }

    public function int(string $param): int
    {
        return (int) ($this->params[$param] ?? 0);
    }
}
