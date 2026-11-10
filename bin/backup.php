<?php
declare(strict_types=1);
/**
 * Dumps the database to backups/<name>-<timestamp>.sql with mysqldump (bundled with XAMPP and MySQL).
 * If mysqldump isn't on PATH set MYSQLDUMP_PATH, e.g. C:\xampp\mysql\bin\mysqldump.exe
 */
if (PHP_SAPI !== 'cli') exit("Run this from the command line.\n");
require dirname(__DIR__) . '/app/bootstrap.php';

use App\Core\Config;

$db = Config::get('db');
$dir = APP_ROOT . '/backups';
if (!is_dir($dir)) mkdir($dir, 0750, true);
$file = $dir . '/' . $db['name'] . '-' . gmdate('Y-m-d\THis\Z') . '.sql';
$bin = getenv('MYSQLDUMP_PATH') ?: (PHP_OS_FAMILY === 'Windows' && is_file('C:\\xampp\\mysql\\bin\\mysqldump.exe') ? 'C:\\xampp\\mysql\\bin\\mysqldump.exe' : 'mysqldump');
$cmd = [$bin, '-h', $db['host'], '-P', (string) $db['port'], '-u', $db['user'], '--single-transaction', '--routines', '--default-character-set=utf8mb4', $db['name']];
$env = getenv() + ['MYSQL_PWD' => $db['password']];
$env['MYSQL_PWD'] = $db['password'];
$proc = proc_open($cmd, [1 => ['file', $file, 'w'], 2 => ['pipe', 'w']], $pipes, null, $env);
if (!is_resource($proc)) {
    fwrite(STDERR, "Could not run \"$bin\". Add MySQL's bin folder to PATH or set MYSQLDUMP_PATH.\n");
    exit(1);
}
$err = stream_get_contents($pipes[2]);
$code = proc_close($proc);
if ($code !== 0) {
    @unlink($file);
    fwrite(STDERR, "Backup failed: $err\n");
    exit($code ?: 1);
}
echo "Backup written to $file\n";
