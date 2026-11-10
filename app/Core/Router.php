<?php
declare(strict_types=1);

namespace App\Core;

/**
 * Minimal router. Patterns use {name} for path segments; {id}-style params named "id" or ending in "Id" must be
 * positive integers. Each route has middleware flags: auth (signed-in user), limit (rate-limit bucket) and a
 * validation schema for the body (or query).
 */
final class Router
{
    private array $routes = [];

    public function add(string $method, string $pattern, callable|array $handler, array $opts = []): void
    {
        $regex = preg_replace_callback('/\{(\w+)\}/', static function ($m) {
            $name = $m[1];
            $isId = $name === 'id' || str_ends_with($name, 'Id');
            return '(?P<' . $name . '>' . ($isId ? '[0-9]+' : '[A-Za-z0-9_-]+') . ')';
        }, $pattern);
        $this->routes[] = [$method, '#^' . $regex . '$#', $handler, $opts];
    }

    public function get(string $p, callable|array $h, array $o = []): void { $this->add('GET', $p, $h, $o); }
    public function post(string $p, callable|array $h, array $o = []): void { $this->add('POST', $p, $h, $o); }
    public function patch(string $p, callable|array $h, array $o = []): void { $this->add('PATCH', $p, $h, $o); }
    public function put(string $p, callable|array $h, array $o = []): void { $this->add('PUT', $p, $h, $o); }
    public function delete(string $p, callable|array $h, array $o = []): void { $this->add('DELETE', $p, $h, $o); }

    public function dispatch(Request $req): never
    {
        $allowed = false;
        foreach ($this->routes as [$method, $regex, $handler, $opts]) {
            if (!preg_match($regex, $req->path, $m)) {
                continue;
            }
            $allowed = true;
            if ($method !== $req->method) {
                continue;
            }
            foreach ($m as $k => $v) {
                if (is_string($k)) {
                    $req->params[$k] = $v;
                    if (($k === 'id' || str_ends_with($k, 'Id')) && (int) $v <= 0) {
                        throw HttpError::badRequest('Invalid id.');
                    }
                }
            }
            if (!empty($opts['limit'])) {
                RateLimiter::hit($opts['limit'], $req);
            }
            if (!empty($opts['auth'])) {
                $req->userId = Session::userId();
                if (!$req->userId) {
                    throw HttpError::unauthorized();
                }
            }
            if (isset($opts['body'])) {
                $req->body = Validator::validate($opts['body'], $req->body);
            }
            if (isset($opts['query'])) {
                $req->valid = Validator::validate($opts['query'], $req->query);
            }
            [$status, $data] = $handler($req) + [1 => null];
            Response::json($data, $status);
        }
        throw $allowed ? new HttpError(405, 'That action is not allowed here.') : HttpError::notFound('Not found.');
    }
}
