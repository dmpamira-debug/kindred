<?php
declare(strict_types=1);

namespace App\Controllers;

use App\Core\Config;
use App\Core\Dates;
use App\Core\Db;
use App\Core\HttpError;
use App\Core\Request;
use App\Core\Session;
use App\Models\Users;

final class AuthController
{
    public static function hashCost(): int
    {
        return Config::get('is_test') ? 4 : 12;
    }

    public static function hash(string $password): string
    {
        return password_hash($password, PASSWORD_BCRYPT, ['cost' => self::hashCost()]);
    }

    /** Also accepts bcrypt hashes created by the earlier Node.js version ($2a$/$2b$). */
    public static function verify(string $password, ?string $hash): bool
    {
        // Compare against a dummy hash when the account doesn't exist, so timing doesn't reveal which emails are registered.
        return password_verify($password, $hash ?? '$2y$12$C6UzMDM.H6dfI/f/IKcEeO5Kf3yZ6VX3lJ4o8e9U1rGv7mE8wTq3W') && $hash !== null;
    }

    public static function register(Request $r): array
    {
        $d = $r->body;
        if (Users::findByEmail($d['email'])) {
            throw HttpError::conflict('An account with that email already exists. Try signing in instead.');
        }
        $tz = isset($d['timezone']) && Dates::isValidTimezone($d['timezone']) ? $d['timezone'] : Config::get('default_timezone');
        try {
            $id = Users::create($d['name'], $d['email'], self::hash($d['password']), $tz);
        } catch (\PDOException $e) {
            if (Db::isDuplicate($e)) throw HttpError::conflict('An account with that email already exists. Try signing in instead.');
            throw $e;
        }
        Session::login($id);
        return [201, ['user' => Users::find($id)]];
    }

    public static function login(Request $r): array
    {
        $user = Users::findByEmail($r->body['email']);
        $ok = self::verify($r->body['password'], $user['password_hash'] ?? null);
        if (!$user || !$ok) {
            throw HttpError::unauthorized('That email and password don’t match. Please try again.');
        }
        // Upgrade older hashes (e.g. from the Node.js version) to the current cost.
        if (password_needs_rehash($user['password_hash'], PASSWORD_BCRYPT, ['cost' => self::hashCost()])) {
            Users::update((int) $user['id'], ['password_hash' => self::hash($r->body['password'])]);
        }
        Session::login((int) $user['id']);
        return [200, ['user' => Users::find((int) $user['id'])]];
    }

    public static function logout(Request $r): array
    {
        Session::logout();
        return [200, ['ok' => true]];
    }

    public static function me(Request $r): array
    {
        $id = Session::userId();
        if (!$id) return [200, ['user' => null]];
        $user = Users::find($id);
        if (!$user) {
            Session::logout();
            return [200, ['user' => null]];
        }
        return [200, ['user' => $user, 'preferences' => Users::preferences($id)]];
    }
}
