<?php
declare(strict_types=1);

namespace App\Core;

/** A single field rule. Build them with the V helpers. */
final class Rule
{
    public bool $required = true;
    public bool $nullable = false;
    public bool $hasDefault = false;
    public mixed $default = null;
    public string $label = 'This field';
    private ?string $requiredMessage = null;
    /** @var callable(mixed, string, array&): mixed */
    private $parser;

    public function __construct(callable $parser, string $label = 'This field')
    {
        $this->parser = $parser;
        $this->label = $label;
    }

    public function optional(): self { $c = clone $this; $c->required = false; return $c; }
    public function nullable(): self { $c = clone $this; $c->nullable = true; $c->required = false; return $c; }
    public function default(mixed $value): self { $c = clone $this; $c->hasDefault = true; $c->default = $value; $c->required = false; return $c; }
    public function forUpdate(): self { $c = clone $this; $c->required = false; $c->hasDefault = false; return $c; }

    public function requiredMessage(): string { return $this->requiredMessage ?? "{$this->label} is required."; }
    public function withRequiredMessage(string $message): self { $c = clone $this; $c->requiredMessage = $message; return $c; }

    public function parse(mixed $value, string $path, array &$errors): mixed
    {
        if ($this->nullable && ($value === null || (is_string($value) && trim($value) === ''))) {
            return null;
        }
        return ($this->parser)($value, $path, $errors);
    }
}
