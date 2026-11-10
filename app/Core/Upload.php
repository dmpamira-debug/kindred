<?php
declare(strict_types=1);

namespace App\Core;

/**
 * Private image uploads. The file type is checked by its contents (not its name), it gets a random name, and it
 * is stored outside the web root in storage/uploads/<userId>/. Images are served only to their owner by
 * GET media/<userId>/<file> (see public/index.php). Stored paths look like "media/12/<32 hex>.jpg".
 */
final class Upload
{
    private const TYPES = ['jpg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp', 'gif' => 'image/gif'];

    /** Returns the uploaded file array for $field, null if none, or throws a friendly error. */
    public static function file(Request $req, string $field): ?array
    {
        $f = $req->files[$field] ?? null;
        if (!$f || !is_array($f) || ($f['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
            return null;
        }
        if (is_array($f['error'])) {
            throw HttpError::badRequest('Please choose one photo.');
        }
        $limitMb = round(Config::get('max_upload_bytes') / 1048576);
        if (in_array($f['error'], [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true) || $f['size'] > Config::get('max_upload_bytes')) {
            throw HttpError::tooLarge("Images must be smaller than $limitMb MB.");
        }
        if ($f['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) {
            throw HttpError::badRequest('That photo didn’t upload. Please try again.');
        }
        return $f;
    }

    public static function detectType(string $path): ?string
    {
        $h = @file_get_contents($path, false, null, 0, 12);
        if ($h === false || strlen($h) < 12) return null;
        if (str_starts_with($h, "\xFF\xD8\xFF")) return 'jpg';
        if (str_starts_with($h, "\x89PNG\r\n\x1A\n")) return 'png';
        if (substr($h, 0, 4) === 'RIFF' && substr($h, 8, 4) === 'WEBP') return 'webp';
        if (str_starts_with($h, 'GIF87a') || str_starts_with($h, 'GIF89a')) return 'gif';
        return null;
    }

    /** Save an uploaded image for a user; returns its media path. */
    public static function saveImage(?array $file, int $userId): ?string
    {
        if (!$file) return null;
        $ext = self::detectType($file['tmp_name']);
        if (!$ext) {
            throw HttpError::badRequest('Please choose a JPG, PNG, WebP or GIF image.');
        }
        $dir = Config::get('upload_dir') . '/' . $userId;
        if (!is_dir($dir) && !mkdir($dir, 0750, true) && !is_dir($dir)) {
            throw new \RuntimeException("Could not create upload folder $dir");
        }
        $name = bin2hex(random_bytes(16)) . '.' . $ext;
        if (!move_uploaded_file($file['tmp_name'], "$dir/$name")) {
            throw new \RuntimeException('Could not save the uploaded file.');
        }
        @chmod("$dir/$name", 0640);
        return "media/$userId/$name";
    }

    public static function deleteImage(?string $mediaPath, int $userId): void
    {
        if (!$mediaPath) return;
        if (!preg_match('#^/?media/(\d+)/([a-f0-9]{32}\.(?:jpg|png|webp|gif))$#', $mediaPath, $m) || (int) $m[1] !== $userId) {
            return;
        }
        @unlink(Config::get('upload_dir') . "/{$m[1]}/{$m[2]}");
    }

    /** Serve media/<userId>/<file> to its owner only. */
    public static function serve(string $userId, string $file): never
    {
        $sessionUser = Session::userId();
        if (!$sessionUser || (string) $sessionUser !== $userId || !preg_match('/^[a-f0-9]{32}\.(jpg|png|webp|gif)$/', $file, $m)) {
            http_response_code(404);
            exit;
        }
        $path = Config::get('upload_dir') . "/$userId/$file";
        if (!is_file($path)) {
            http_response_code(404);
            exit;
        }
        Response::file($path, self::TYPES[$m[1]], 'private, max-age=86400');
    }

    public static function deleteUserFolder(int $userId): void
    {
        $dir = Config::get('upload_dir') . '/' . $userId;
        if (!is_dir($dir)) return;
        foreach (glob("$dir/*") ?: [] as $f) {
            @unlink($f);
        }
        @rmdir($dir);
    }
}
