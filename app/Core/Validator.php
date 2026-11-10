<?php
declare(strict_types=1);

namespace App\Core;

/**
 * Input validation. A schema is an array of field => Rule. Unknown fields are dropped.
 * Failing input produces HTTP 400 with { error, details: { fields: { name: message } } }.
 *
 *   Validator::validate(['name' => V::text(120, 'Name')], $input)
 *   Validator::validate(V::partial($schema), $input)   // for updates: everything optional, no defaults
 */
final class Validator
{
    public static function validate(array $schema, mixed $input): array
    {
        $errors = [];
        $out = self::object($schema, is_array($input) ? $input : [], '', $errors);
        if ($errors) {
            throw HttpError::badRequest(reset($errors), ['fields' => $errors]);
        }
        return $out;
    }

    /** @internal */
    public static function object(array $schema, array $input, string $prefix, array &$errors): array
    {
        $out = [];
        foreach ($schema as $field => $rule) {
            $path = $prefix === '' ? $field : "$prefix.$field";
            $present = array_key_exists($field, $input) && $input[$field] !== null;
            if (!$present) {
                if (array_key_exists($field, $input) && $rule->nullable) {
                    $out[$field] = null; // explicit null clears an optional value
                } elseif ($rule->hasDefault) {
                    $out[$field] = $rule->default;
                } elseif ($rule->required) {
                    $errors[$path] ??= $rule->requiredMessage();
                }
                continue;
            }
            try {
                $out[$field] = $rule->parse($input[$field], $path, $errors);
            } catch (Invalid $e) {
                $errors[$path] ??= $e->getMessage();
            }
        }
        return $out;
    }
}
