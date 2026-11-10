<?php
declare(strict_types=1);

namespace App\Core;

/** @internal thrown by a rule when a value is not acceptable */
final class Invalid extends \RuntimeException
{
}
