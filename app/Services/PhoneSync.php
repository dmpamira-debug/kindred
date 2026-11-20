<?php
declare(strict_types=1);

namespace App\Services;

use App\Core\Db;
use App\Models\Contacts;

/**
 * Keeps people in Kindred in step with the address book of the user's phone (sent by the mobile app).
 *
 * - New address-book entries become people in Kindred (source 'phone', no group yet). If someone with the
 *   same phone number or exactly the same name is already in Kindred, the entry is linked to them instead
 *   of creating a duplicate.
 * - Changes on the phone (name, number, email, birthday) are copied over — unless that field was edited
 *   in Kindred since the last sync; the user's own edits always win.
 * - When an entry is deleted from the phone, the person is removed from Kindred only if nothing was ever
 *   added to them in Kindred (no conversations, memories, notes, groups, reminders…). Otherwise they stay.
 * - People synced from a phone who haven't been put in a group don't get "reconnect" nudges (see
 *   Suggestions), so syncing a long address book never floods the user with suggestions.
 *
 * Nothing is ever written back to the phone.
 */
final class PhoneSync
{
    public const MAX_UPSERTS = 250;
    public const MAX_REMOVED = 2000;

    /** Keep only + and digits; null when it can't be a phone number. */
    public static function cleanPhone(mixed $v): ?string
    {
        if (!is_string($v)) return null;
        $v = trim($v);
        if ($v === '' || !preg_match('/^[+0-9 ()\-.\/]{4,40}$/', $v)) return null;
        $digits = preg_replace('/\D+/', '', $v);
        if (strlen($digits) < 4) return null;
        return mb_substr(preg_replace('/\s+/', ' ', $v), 0, 40);
    }

    /** The last 9 digits identify a number whether it was saved with or without the country code. */
    public static function phoneKey(?string $phone): ?string
    {
        if (!$phone) return null;
        $digits = preg_replace('/\D+/', '', $phone);
        return strlen($digits) >= 6 ? substr($digits, -9) : null;
    }

    private static function cleanEmail(mixed $v): ?string
    {
        if (!is_string($v)) return null;
        $v = mb_strtolower(trim($v));
        return ($v !== '' && mb_strlen($v) <= 190 && filter_var($v, FILTER_VALIDATE_EMAIL)) ? $v : null;
    }

    /** Accepts "Y-m-d"; a missing year is sent as "--MM-DD" and stored as 2000-MM-DD with has_year = 0. */
    private static function cleanBirthday(mixed $v): array
    {
        if (!is_string($v)) return [null, 1];
        if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $v, $m) && checkdate((int) $m[2], (int) $m[3], (int) $m[1]) && (int) $m[1] >= 1900 && $v <= gmdate('Y-m-d')) {
            return [$v, 1];
        }
        if (preg_match('/^--(\d{2})-(\d{2})$/', $v, $m) && checkdate((int) $m[1], (int) $m[2], 2000)) {
            return ["2000-{$m[1]}-{$m[2]}", 0];
        }
        return [null, 1];
    }

    /** Turn one entry from the app into clean values (or null when it has no usable name). */
    public static function normalise(array $entry): ?array
    {
        $ref = is_string($entry['ref'] ?? null) ? trim($entry['ref']) : '';
        $name = is_string($entry['name'] ?? null) ? trim(preg_replace('/\s+/u', ' ', $entry['name'])) : '';
        if ($ref === '' || strlen($ref) > 191 || $name === '') return null;
        $phone = null;
        foreach ((array) ($entry['phones'] ?? []) as $p) { if ($phone = self::cleanPhone($p)) break; }
        $email = null;
        foreach ((array) ($entry['emails'] ?? []) as $e) { if ($email = self::cleanEmail($e)) break; }
        [$birthday, $hasYear] = self::cleanBirthday($entry['birthday'] ?? null);
        return [
            'ref' => $ref, 'name' => mb_substr($name, 0, 120), 'phone' => $phone, 'email' => $email,
            'birthday' => $birthday, 'birthday_has_year' => $hasYear,
        ];
    }

    private static function touchDevice(int $userId, string $deviceId, ?string $label, ?string $platform): void
    {
        Db::exec(
            'INSERT INTO user_devices (user_id, device_id, label, platform, last_sync_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())
             ON DUPLICATE KEY UPDATE label = COALESCE(VALUES(label), label), platform = COALESCE(VALUES(platform), platform), last_sync_at = UTC_TIMESTAMP()',
            [$userId, $deviceId, $label, $platform]
        );
    }

    /** Apply one batch of changes from a phone. */
    public static function sync(int $userId, array $body): array
    {
        $deviceId = $body['device_id'];
        $result = ['created' => 0, 'updated' => 0, 'linked' => 0, 'unchanged' => 0, 'skipped' => 0, 'removed' => 0, 'kept' => 0, 'links' => []];

        Db::transaction(static function () use ($userId, $deviceId, $body, &$result) {
            self::touchDevice($userId, $deviceId, $body['device_name'] ?? null, $body['platform'] ?? null);

            $links = [];
            foreach (Db::all('SELECT * FROM contact_device_links WHERE user_id = ? AND device_id = ?', [$userId, $deviceId]) as $l) {
                $links[$l['device_ref']] = $l;
            }

            // People this phone isn't linked to yet, for matching by number or exact name.
            $linkedHere = array_flip(array_map(static fn ($l) => (int) $l['contact_id'], $links));
            $byPhone = $byName = [];
            foreach (Db::all('SELECT id, name, phone, email, birthday FROM contacts WHERE user_id = ?', [$userId]) as $c) {
                if (isset($linkedHere[(int) $c['id']])) continue;
                if ($k = self::phoneKey($c['phone'])) $byPhone[$k] ??= $c;
                $byName[mb_strtolower($c['name'])] ??= $c;
            }

            foreach ($body['upserts'] ?? [] as $raw) {
                $e = is_array($raw) ? self::normalise($raw) : null;
                if (!$e) { $result['skipped']++; continue; }

                if (isset($links[$e['ref']]) && !isset($links[$e['ref']]['id'])) { $result['unchanged']++; continue; } // repeated in this batch
                if (isset($links[$e['ref']])) {
                    $status = self::applyChanges($userId, $links[$e['ref']], $e);
                    $result[$status]++;
                    $result['links'][] = ['ref' => $e['ref'], 'contact_id' => (int) $links[$e['ref']]['contact_id'], 'status' => $status];
                    continue;
                }

                $match = null;
                if (($k = self::phoneKey($e['phone'])) && isset($byPhone[$k])) $match = $byPhone[$k];
                elseif (isset($byName[mb_strtolower($e['name'])])) $match = $byName[mb_strtolower($e['name'])];

                if ($match) {
                    // Someone already in Kindred: link, and fill in only what's missing there.
                    $fill = [];
                    if (!$match['phone'] && $e['phone']) $fill['phone'] = $e['phone'];
                    if (!$match['email'] && $e['email']) $fill['email'] = $e['email'];
                    if (!$match['birthday'] && $e['birthday']) { $fill['birthday'] = $e['birthday']; $fill['birthday_has_year'] = $e['birthday_has_year']; }
                    if ($fill) {
                        $set = implode(', ', array_map(static fn ($f) => "$f = ?", array_keys($fill)));
                        Db::exec("UPDATE contacts SET $set WHERE id = ? AND user_id = ?", [...array_values($fill), $match['id'], $userId]);
                        if (isset($fill['birthday'])) Contacts::syncBirthday($userId, (int) $match['id'], $match['name'], $fill['birthday']);
                    }
                    $contactId = (int) $match['id'];
                    unset($byName[mb_strtolower($match['name'])]);
                    if ($k = self::phoneKey($match['phone'])) unset($byPhone[$k]);
                    $status = 'linked';
                } else {
                    $contactId = Db::insert(
                        "INSERT INTO contacts (user_id, name, phone, email, birthday, birthday_has_year, source) VALUES (?, ?, ?, ?, ?, ?, 'phone')",
                        [$userId, $e['name'], $e['phone'], $e['email'], $e['birthday'], $e['birthday_has_year']]
                    );
                    if ($e['birthday']) Contacts::syncBirthday($userId, $contactId, $e['name'], $e['birthday']);
                    $status = 'created';
                }
                Db::exec(
                    'INSERT INTO contact_device_links (user_id, contact_id, device_id, device_ref, synced_name, synced_phone, synced_email, synced_birthday, synced_birthday_has_year)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    [$userId, $contactId, $deviceId, $e['ref'], $e['name'], $e['phone'], $e['email'], $e['birthday'], $e['birthday_has_year']]
                );
                $links[$e['ref']] = ['contact_id' => $contactId];
                $result[$status]++;
                $result['links'][] = ['ref' => $e['ref'], 'contact_id' => $contactId, 'status' => $status];
            }

            foreach (array_unique($body['removed'] ?? []) as $ref) {
                if (!is_string($ref) || !isset($links[$ref]['id'])) continue;
                $outcome = self::unlink($userId, $links[$ref]);
                $result[$outcome]++;
                unset($links[$ref]);
            }
        });

        return $result;
    }

    /** Copy phone changes onto a linked person, field by field, unless the field was changed in Kindred. */
    private static function applyChanges(int $userId, array $link, array $e): string
    {
        $c = Db::one('SELECT id, name, phone, email, birthday, birthday_has_year FROM contacts WHERE id = ? AND user_id = ?', [$link['contact_id'], $userId]);
        if (!$c) return 'unchanged';

        $changes = [];
        foreach (['name', 'phone', 'email'] as $f) {
            $phoneChanged = (string) $e[$f] !== (string) $link["synced_$f"];
            $untouchedInKindred = (string) $c[$f] === (string) $link["synced_$f"];
            if ($phoneChanged && $untouchedInKindred && ($f !== 'name' || $e['name'] !== '')) $changes[$f] = $e[$f];
        }
        $phoneBirthday = $e['birthday'] . '|' . $e['birthday_has_year'];
        $syncedBirthday = $link['synced_birthday'] . '|' . (int) $link['synced_birthday_has_year'];
        $kindredBirthday = $c['birthday'] . '|' . (int) $c['birthday_has_year'];
        if ($phoneBirthday !== $syncedBirthday && $kindredBirthday === $syncedBirthday) {
            $changes['birthday'] = $e['birthday'];
            $changes['birthday_has_year'] = $e['birthday_has_year'];
        }

        if ($changes) {
            $set = implode(', ', array_map(static fn ($f) => "$f = ?", array_keys($changes)));
            Db::exec("UPDATE contacts SET $set WHERE id = ? AND user_id = ?", [...array_values($changes), $c['id'], $userId]);
            if (array_key_exists('birthday', $changes) || array_key_exists('name', $changes)) {
                Contacts::syncBirthday($userId, (int) $c['id'], $changes['name'] ?? $c['name'], array_key_exists('birthday', $changes) ? $changes['birthday'] : $c['birthday']);
            }
        }
        Db::exec(
            'UPDATE contact_device_links SET synced_name = ?, synced_phone = ?, synced_email = ?, synced_birthday = ?, synced_birthday_has_year = ?, last_synced_at = UTC_TIMESTAMP() WHERE id = ?',
            [$e['name'], $e['phone'], $e['email'], $e['birthday'], $e['birthday_has_year'], $link['id']]
        );
        return $changes ? 'updated' : 'unchanged';
    }

    /** True when nothing was ever added to this person in Kindred. */
    public static function untouched(int $userId, int $contactId): bool
    {
        $c = Db::one('SELECT source, notes, interests, conversation_topics, is_priority, profile_picture, preferred_contact_frequency FROM contacts WHERE id = ? AND user_id = ?', [$contactId, $userId]);
        if (!$c || $c['source'] !== 'phone') return false;
        if ($c['notes'] || $c['interests'] || $c['conversation_topics'] || $c['is_priority'] || $c['profile_picture'] || $c['preferred_contact_frequency']) return false;
        $used = Db::value(
            "SELECT (SELECT COUNT(*) FROM interactions WHERE contact_id = ?)
                  + (SELECT COUNT(*) FROM memories WHERE contact_id = ?)
                  + (SELECT COUNT(*) FROM reminders WHERE contact_id = ?)
                  + (SELECT COUNT(*) FROM contact_category_assignments WHERE contact_id = ?)
                  + (SELECT COUNT(*) FROM important_dates WHERE contact_id = ? AND date_type <> 'birthday')",
            [$contactId, $contactId, $contactId, $contactId, $contactId]
        );
        return (int) $used === 0;
    }

    /** Forget one phone entry. Returns 'removed' when the person was deleted, 'kept' when they stay. */
    private static function unlink(int $userId, array $link): string
    {
        Db::exec('DELETE FROM contact_device_links WHERE id = ?', [$link['id']]);
        $contactId = (int) $link['contact_id'];
        $stillLinked = (int) Db::value('SELECT COUNT(*) FROM contact_device_links WHERE contact_id = ?', [$contactId]);
        if ($stillLinked === 0 && self::untouched($userId, $contactId)) {
            Db::exec('DELETE FROM contacts WHERE id = ? AND user_id = ?', [$contactId, $userId]);
            return 'removed';
        }
        return 'kept';
    }

    /** What this phone is linked to (lets a reinstalled app work out what was deleted meanwhile). */
    public static function state(int $userId, string $deviceId): array
    {
        $device = Db::one('SELECT device_id, label, platform, last_sync_at, created_at FROM user_devices WHERE user_id = ? AND device_id = ?', [$userId, $deviceId]);
        $links = Db::all('SELECT device_ref AS ref, contact_id FROM contact_device_links WHERE user_id = ? AND device_id = ? ORDER BY id', [$userId, $deviceId]);
        foreach ($links as &$l) $l['contact_id'] = (int) $l['contact_id'];
        unset($l);
        return ['device' => $device, 'links' => $links];
    }

    /** Every phone syncing to this account, with how many people each one links. */
    public static function devices(int $userId): array
    {
        return Db::all(
            'SELECT d.device_id, d.label, d.platform, d.last_sync_at, d.created_at,
                    (SELECT COUNT(*) FROM contact_device_links l WHERE l.user_id = d.user_id AND l.device_id = d.device_id) AS contacts
               FROM user_devices d WHERE d.user_id = ? ORDER BY d.last_sync_at DESC',
            [$userId]
        );
    }

    /** Stop syncing a phone. With $removePeople, people only ever synced from it (and untouched) are removed too. */
    public static function disconnect(int $userId, string $deviceId, bool $removePeople): array
    {
        return Db::transaction(static function () use ($userId, $deviceId, $removePeople) {
            $removed = $kept = 0;
            foreach (Db::all('SELECT * FROM contact_device_links WHERE user_id = ? AND device_id = ?', [$userId, $deviceId]) as $l) {
                if ($removePeople) {
                    self::unlink($userId, $l) === 'removed' ? $removed++ : $kept++;
                } else {
                    Db::exec('DELETE FROM contact_device_links WHERE id = ?', [$l['id']]);
                    $kept++;
                }
            }
            Db::exec('DELETE FROM user_devices WHERE user_id = ? AND device_id = ?', [$userId, $deviceId]);
            return ['removed' => $removed, 'kept' => $kept];
        });
    }
}
