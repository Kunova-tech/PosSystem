package com.aiosnova.possystem.code;

import jakarta.validation.constraints.Positive;

public record GenerateItemCodeRequest(@Positive Long categoryId) {
}
