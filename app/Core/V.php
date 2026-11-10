<?php
declare(strict_types=1);

namespace App\Core;

/** Rule builders for Validator schemas. Messages are written for people, not developers. */
final class V
{
    public static function toBool(mixed $v): ?bool
    {
        if ($v === true || $v === 1 || $v === '1' || $v === 'true' || $v === 'on') return true;
        if ($v === false || $v === 0 || $v === '0' || $v === 'false' || $v === 'off' || $v === '') return false;
        return null;
    }

    /** Required trimmed text. */
    public static function text(int $max, string $label): Rule
    {
        return new Rule(static function ($v) use ($max, $label) {
            if (!is_string($v) && !is_int($v) && !is_float($v)) throw new Invalid("$label is required.");
            $s = trim((string) $v);
            if ($s === '') throw new Invalid("$label is required.");
            if (mb_strlen($s) > $max) throw new Invalid("$label is too long (max $max characters).");
            return $s;
        }, $label);
    }

    /** Optional text; empty becomes null. */
    public static function optText(int $max, string $label = 'This field'): Rule
    {
        return self::text($max, $label)->nullable();
    }

    public static function email(): Rule
    {
        return new Rule(static function ($v) {
            $s = is_string($v) ? mb_strtolower(trim($v)) : '';
            if ($s === '' || !filter_var($s, FILTER_VALIDATE_EMAIL)) throw new Invalid('Please enter a valid email address.');
            if (mb_strlen($s) > 190) throw new Invalid('That email address is too long.');
            return $s;
        }, 'Email');
    }

    public static function password(): Rule
    {
        return new Rule(static function ($v) {
            if (!is_string($v) || strlen($v) < 8) throw new Invalid('Passwords need at least 8 characters.');
            if (strlen($v) > 200) throw new Invalid('That password is too long.');
            return $v;
        }, 'Password');
    }

    /** Any non-empty string, not trimmed (e.g. a password to check). */
    public static function secret(string $message): Rule
    {
        return (new Rule(static function ($v) use ($message) {
            if (!is_string($v) || $v === '') throw new Invalid($message);
            if (strlen($v) > 200) throw new Invalid('That is too long.');
            return $v;
        }))->withRequiredMessage($message);
    }

    public static function bool(): Rule
    {
        return new Rule(static function ($v) {
            $b = self::toBool($v);
            if ($b === null) throw new Invalid('Please choose yes or no.');
            return $b;
        });
    }

    public static function int(int $min, int $max, string $label = 'This number', ?string $minMessage = null): Rule
    {
        return new Rule(static function ($v) use ($min, $max, $label, $minMessage) {
            if (is_string($v)) $v = trim($v);
            if (!is_int($v) && !(is_string($v) && preg_match('/^-?\d+$/', $v)) && !(is_float($v) && floor($v) == $v)) {
                throw new Invalid("$label must be a whole number.");
            }
            $n = (int) $v;
            if ($n < $min) throw new Invalid($minMessage ?? "$label must be at least $min.");
            if ($n > $max) throw new Invalid("$label must be $max or less.");
            return $n;
        }, $label);
    }

    /** Optional positive id; empty becomes null. */
    public static function optId(string $label = 'Id'): Rule
    {
        return self::int(1, PHP_INT_MAX, $label, 'Invalid id.')->nullable();
    }

    public static function enum(array $values, string $message = 'Please choose one of the options.'): Rule
    {
        return new Rule(static function ($v) use ($values, $message) {
            if (!is_string($v) || !in_array($v, $values, true)) throw new Invalid($message);
            return $v;
        });
    }

    /** Calendar date YYYY-MM-DD (years 1900–2200). */
    public static function ymd(string $label = 'Date'): Rule
    {
        return new Rule(static function ($v) use ($label) {
            if (!is_string($v) || !preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $v, $m)
                || !checkdate((int) $m[2], (int) $m[3], (int) $m[1]) || (int) $m[1] < 1900 || (int) $m[1] > 2200) {
                throw new Invalid("$label must be a valid date.");
            }
            return $v;
        }, $label);
    }

    public static function optYmd(string $label = 'Date'): Rule
    {
        return self::ymd($label)->nullable();
    }

    /** A moment in time (ISO 8601, with or without zone). Returns a UTC "Y-m-d H:i:s" string for MySQL. */
    public static function datetime(string $label = 'Date and time', ?int $maxSecondsAhead = null, ?string $futureMessage = null): Rule
    {
        return new Rule(static function ($v) use ($label, $maxSecondsAhead, $futureMessage) {
            if (!is_string($v) || trim($v) === '' || strlen($v) > 40) throw new Invalid("$label must be a valid date and time.");
            try {
                $d = new \DateTimeImmutable($v, new \DateTimeZone('UTC'));
            } catch (\Exception) {
                throw new Invalid("$label must be a valid date and time.");
            }
            $d = $d->setTimezone(new \DateTimeZone('UTC'));
            $year = (int) $d->format('Y');
            if ($year < 1900 || $year > 2200) throw new Invalid("$label must be a valid date and time.");
            if ($maxSecondsAhead !== null && $d->getTimestamp() > time() + $maxSecondsAhead) {
                throw new Invalid($futureMessage ?? "$label can’t be in the future.");
            }
            return $d->format('Y-m-d H:i:s');
        }, $label);
    }

    /** Clock time HH:MM or HH:MM:SS. */
    public static function time(): Rule
    {
        return new Rule(static function ($v) {
            if (!is_string($v) || !preg_match('/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/', $v)) throw new Invalid('Times must look like 18:30.');
            return strlen($v) === 5 ? "$v:00" : $v;
        });
    }

    public static function regex(string $pattern, string $message): Rule
    {
        return new Rule(static function ($v) use ($pattern, $message) {
            $s = is_string($v) ? trim($v) : '';
            if (!preg_match($pattern, $s)) throw new Invalid($message);
            return $s;
        });
    }

    /** A list of items, each validated by $item (a Rule) or an object schema (array). */
    public static function list(Rule|array $item, int $max, int $min = 0, ?string $minMessage = null, string $label = 'List'): Rule
    {
        return new Rule(static function ($v, string $path, array &$errors) use ($item, $max, $min, $minMessage, $label) {
            if (!is_array($v) || !array_is_list($v)) throw new Invalid("$label is not valid.");
            if (count($v) < $min) throw new Invalid($minMessage ?? "Choose at least $min.");
            if (count($v) > $max) throw new Invalid("$label can have at most $max items.");
            $out = [];
            foreach ($v as $i => $value) {
                if (is_array($item)) {
                    if (!is_array($value)) throw new Invalid("$label is not valid.");
                    $out[] = Validator::object($item, $value, "$path.$i", $errors);
                } else {
                    try {
                        $out[] = $item->parse($value, "$path.$i", $errors);
                    } catch (Invalid $e) {
                        $errors["$path.$i"] ??= $e->getMessage();
                    }
                }
            }
            return $out;
        }, $label);
    }

    /** A nested object. */
    public static function object(array $schema): Rule
    {
        return new Rule(static function ($v, string $path, array &$errors) use ($schema) {
            if (!is_array($v)) throw new Invalid('This is not valid.');
            return Validator::object($schema, $v, $path, $errors);
        });
    }

    /** For updates: every field optional and no defaults (an update only changes what it sends). */
    public static function partial(array $schema): array
    {
        return array_map(static fn (Rule $r) => $r->forUpdate(), $schema);
    }
}
