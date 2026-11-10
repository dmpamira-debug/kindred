<?php
declare(strict_types=1);

/**
 * Front controller. Every request that is not a real file in public/ comes here:
 *   api/...            JSON API
 *   media/<uid>/<file> private uploaded photos (owner only)
 *   <page>             clean URLs for the HTML pages (e.g. "dashboard" -> dashboard.html)
 *
 * Works at the domain root, in a subfolder (XAMPP: http://localhost/relationship-platform/) and with
 * PHP's built-in server: php -S localhost:8000 -t public public/index.php
 */

use App\Core\Config;
use App\Core\Db;
use App\Core\HttpError;
use App\Core\Migrator;
use App\Core\RateLimiter;
use App\Core\Request;
use App\Core\Response;
use App\Core\Router;
use App\Core\Session;
use App\Core\Upload;
use App\Services\Scheduler;

require dirname(__DIR__) . '/app/bootstrap.php';

// ── Work out the app's base path and the path inside the app ──
$uriPath = rawurldecode(parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/');
$scriptDir = str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/index.php'));
$base = PHP_SAPI === 'cli-server' ? '' : rtrim($scriptDir, '/');
// Reached through the project folder's .htaccess (which rewrites into public/), the URL doesn't contain /public.
if (str_ends_with($base, '/public') && !str_starts_with($uriPath, $base . '/') && $uriPath !== $base) {
    $base = substr($base, 0, -strlen('/public'));
}
$GLOBALS['APP_BASE'] = $base === '' ? '/' : $base . '/';
$path = str_starts_with($uriPath, $base . '/') ? substr($uriPath, strlen($base) + 1) : ltrim($uriPath, '/');
$path = trim($path, '/');

// PHP's built-in server: let it serve real files directly.
if (PHP_SAPI === 'cli-server' && $path !== '' && !str_contains($path, '..') && is_file(__DIR__ . '/' . $path) && !str_ends_with($path, '.php')) {
    return false;
}

Response::securityHeaders();

// Run overdue background jobs after the response has been sent (SCHEDULER=auto; see app/Services/Scheduler.php).
register_shutdown_function(static function (): void {
    if (Config::get('scheduler') !== 'auto' || Config::get('is_test')) return;
    if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
    if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
    elseif (function_exists('litespeed_finish_request')) litespeed_finish_request();
    try {
        if (Db::isConnected() && Scheduler::anyDue()) Scheduler::runDue();
    } catch (\Throwable $e) {
        error_log('[scheduler] ' . $e->getMessage());
    }
});

if ($path === 'api' || str_starts_with($path, 'api/')) {
    handleApi(substr($path, 3) ?: '/');
}

if (preg_match('#^media/(\d+)/([^/]+)$#', $path, $m)) {
    try {
        Upload::serve($m[1], $m[2]);
    } catch (\Throwable $e) {
        http_response_code(404);
        exit;
    }
}

// Clean page URLs: "" -> index.html, "dashboard" -> dashboard.html
$page = $path === '' ? 'index' : $path;
if (preg_match('/^[a-z0-9-]+(\.html)?$/', $page)) {
    $file = __DIR__ . '/' . (str_ends_with($page, '.html') ? $page : "$page.html");
    if (is_file($file)) {
        header('Content-Type: text/html; charset=utf-8');
        header('Cache-Control: no-cache');
        readfile($file);
        exit;
    }
}

notFoundPage();

// ───────────────────────────────────────────────────────────────────────────

function notFoundPage(): never
{
    http_response_code(404);
    header('Content-Type: text/html; charset=utf-8');
    $html = (string) file_get_contents(__DIR__ . '/404.html');
    // Relative links in 404.html must resolve from the app root even for deep URLs.
    $html = preg_replace('/<head>/i', '<head><base href="' . htmlspecialchars($GLOBALS['APP_BASE'], ENT_QUOTES) . '">', $html, 1);
    echo $html;
    exit;
}

function apiError(int $status, string $message, ?array $details = null): never
{
    Response::json(['error' => $message] + ($details ? ['details' => $details] : []), $status);
}

function handleApi(string $apiPath): never
{
    header('X-Robots-Tag: noindex');
    set_exception_handler(static function (\Throwable $e): void {
        if ($e instanceof HttpError) apiError($e->status, $e->getMessage(), $e->details);
        if ($e instanceof \PDOException && Db::isConnectionError($e)) {
            error_log('[db] ' . $e->getMessage());
            apiError(503, 'We are having trouble reaching our database. Please try again in a moment.'
                . (Config::get('debug') ? ' (' . $e->getMessage() . ')' : ''));
        }
        error_log('[api] ' . $e::class . ': ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
        apiError(500, 'Something went wrong on our side. Please try again.'
            . (Config::get('debug') ? ' (' . $e->getMessage() . ' — ' . basename($e->getFile()) . ':' . $e->getLine() . ')' : ''));
    });
    set_error_handler(static function (int $no, string $msg, string $file, int $line): bool {
        if (!(error_reporting() & $no)) return false;
        throw new \ErrorException($msg, 0, $no, $file, $line);
    });

    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    // CORS: same-origin by default; extra origins can be allowed in .env (CORS_ORIGINS).
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin !== '' && in_array($origin, Config::get('cors_origins'), true)) {
        header("Access-Control-Allow-Origin: $origin");
        header('Access-Control-Allow-Credentials: true');
        header('Access-Control-Allow-Headers: Content-Type, X-Requested-With, X-Participant-Token, X-HTTP-Method-Override');
        header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE');
        header('Vary: Origin');
        if ($method === 'OPTIONS') {
            http_response_code(204);
            exit;
        }
    }

    // CSRF protection: browsers can't add this header to cross-site form posts.
    if ($method !== 'GET' && $method !== 'HEAD' && ($_SERVER['HTTP_X_REQUESTED_WITH'] ?? '') !== 'kindred') {
        apiError(403, 'This request was blocked for your security. Please reload the page and try again.');
    }

    // Keep the database schema up to date automatically (AUTO_MIGRATE=true, the default).
    if (Config::get('auto_migrate') && !Migrator::isCurrent()) {
        Migrator::migrate();
    }

    $req = Request::capture($apiPath === '' ? '/' : $apiPath);
    // Public game endpoints have their own per-player limits (see routes.php).
    if ($apiPath !== '/health' && !str_starts_with($apiPath, '/public/sessions/')) RateLimiter::hit('api', $req);

    $router = new Router();
    (require APP_ROOT . '/app/routes.php')($router);
    $router->dispatch($req);
}
